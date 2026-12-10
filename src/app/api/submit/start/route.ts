/**
 * Step 1 of a submission.
 * Validates the questionnaire, finds or creates the supplier's SharePoint
 * folder, creates a folder for this submission and opens one upload session
 * per attached file. Returns signed tokens for the upload and complete steps.
 */
import { errorResponse, json, makeSubmissionId, readJson, submissionFolderName, type SubmissionTokenPayload, type UploadTokenPayload } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { getForm } from "@/lib/forms";
import { createUploadSession, ensureChildFolder, ensureFolderPath } from "@/lib/graph/drive";
import { safeFileName, safeName } from "@/lib/names";
import {
  ALLOWED_EXTENSIONS,
  DOC_CODES,
  DOC_SLOTS,
  IMAGE_EXTENSIONS,
  MAX_FILES_PER_SLOT,
  MAX_FILES_TOTAL,
  fileExtension,
  normalizeSupplierData,
  validateDocuments,
  validateSupplierData,
  type DocCode,
} from "@/lib/questionnaire";
import { signToken } from "@/lib/tokens";

export const runtime = "nodejs";
export const maxDuration = 60;

const TOKEN_TTL = 6 * 3600;

interface StartBody {
  formId?: string;
  data?: unknown;
  files?: { code?: string; name?: string; size?: number }[];
  website?: string; // honeypot
}

export async function POST(req: Request) {
  try {
    const body = await readJson<StartBody>(req, 200_000);
    if (!body) return json({ error: "Invalid request" }, 400);

    const form = getForm(body.formId);
    if (!form) return json({ error: "Unknown form" }, 404);
    if (body.website) return json({ error: "Invalid request" }, 400);

    const env = getEnv();
    const data = normalizeSupplierData(body.data);
    const errors = validateSupplierData(data);

    // Validate the declared files
    const files = Array.isArray(body.files) ? body.files : [];
    if (files.length > MAX_FILES_TOTAL) return json({ error: `Please attach at most ${MAX_FILES_TOTAL} files in total.` }, 422);
    const counts: Partial<Record<DocCode, number>> = {};
    for (const f of files) {
      const code = f.code as DocCode;
      const name = typeof f.name === "string" ? f.name : "";
      const size = typeof f.size === "number" ? f.size : -1;
      if (!DOC_CODES.includes(code) || !name || name.length > 255) return json({ error: "Invalid file list" }, 400);
      const ext = fileExtension(name);
      const allowed = code === "STAMP" ? IMAGE_EXTENSIONS : ALLOWED_EXTENSIONS;
      if (!allowed.includes(ext)) errors[`doc:${code}`] = `"${name}" is not an accepted file type (${allowed.join(", ")})`;
      if (!Number.isInteger(size) || size <= 0) errors[`doc:${code}`] = `"${name}" is empty`;
      else if (size > env.maxFileBytes) errors[`doc:${code}`] = `"${name}" is larger than ${Math.round(env.maxFileBytes / 1048576)} MB`;
      counts[code] = (counts[code] ?? 0) + 1;
      if (counts[code]! > MAX_FILES_PER_SLOT) errors[`doc:${code}`] = `At most ${MAX_FILES_PER_SLOT} files per document`;
    }
    if ((counts.STAMP ?? 0) > 1) errors["doc:STAMP"] = "Please attach a single stamp image";
    for (const [k, v] of Object.entries(validateDocuments(data, counts))) errors[k] ??= v;

    if (Object.keys(errors).length) {
      return json({ error: "Please correct the highlighted fields.", errors }, 422);
    }

    // SharePoint folders: <root>/<company>/<supplier>/<submission>
    const submittedAt = new Date();
    const submissionId = makeSubmissionId(form, submittedAt);
    const companyFolder = await ensureFolderPath(`${env.rootFolder}/${form.sharepointFolder}`);
    const supplierName = safeName(data.a1LegalName, "Unnamed Supplier");
    const supplierFolder = await ensureChildFolder(companyFolder.id, supplierName);
    const submissionFolder = await ensureChildFolder(supplierFolder.id, submissionFolderName(submissionId, submittedAt));

    // One upload session per file (a few at a time)
    const uploads: { index: number; uploadToken: string }[] = [];
    const queue = files.map((f, index) => ({ ...f, index }));
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          const slot = DOC_SLOTS.find((s) => s.code === f.code)!;
          const fileName = safeFileName(f.name!, `${slot.code} - `);
          const session = await createUploadSession(submissionFolder.id, fileName, "rename");
          uploads.push({
            index: f.index,
            uploadToken: signToken({ u: session.uploadUrl, s: f.size!, sid: submissionId } satisfies UploadTokenPayload, TOKEN_TTL),
          });
        }
      }),
    );
    uploads.sort((a, b) => a.index - b.index);

    const submissionToken = signToken(
      {
        f: form.id,
        sid: submissionId,
        at: submittedAt.getTime(),
        nm: supplierName,
        sfi: supplierFolder.id,
        sfu: supplierFolder.webUrl,
        ssi: submissionFolder.id,
        ssu: submissionFolder.webUrl,
      } satisfies SubmissionTokenPayload,
      TOKEN_TTL,
    );

    return json({ submissionId, submissionToken, uploads });
  } catch (e) {
    return errorResponse(e, "submit/start");
  }
}
