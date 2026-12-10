/**
 * Step 3: after all files are uploaded. Checks the uploaded files server-side,
 * generates the completed questionnaire PDF, saves the signature and a JSON
 * copy into the submission folder, and appends rows to the company's Excel
 * register. Safe to call twice (idempotent per submission).
 */
import { errorResponse, json, readJson, type SubmissionTokenPayload } from "@/lib/api";
import { getForm } from "@/lib/forms";
import { appendRows } from "@/lib/graph/excel";
import { downloadItem, listChildren, uploadBytes } from "@/lib/graph/drive";
import { safeName } from "@/lib/names";
import { buildQuestionnairePdf } from "@/lib/pdf";
import {
  DOC_CODES,
  fileExtension,
  normalizeSupplierData,
  riskFlags,
  validateDocuments,
  validateSupplierData,
  valueTier,
  type DocCode,
} from "@/lib/questionnaire";
import { DOCUMENTS_TABLE, SUPPLIERS_TABLE, documentRows, supplierRow, type RegisterContext, type StoredDoc } from "@/lib/register";
import { verifyToken } from "@/lib/tokens";

export const runtime = "nodejs";
export const maxDuration = 60;

const RECORD_FILE = "submission.json";
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

interface CompleteBody {
  submissionToken?: string;
  formId?: string;
  data?: unknown;
  signature?: string;
}

function decodeSignature(dataUrl: unknown): Uint8Array | null {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,") || dataUrl.length > 700_000) return null;
  const bytes = new Uint8Array(Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64"));
  return PNG_MAGIC.every((b, i) => bytes[i] === b) ? bytes : null;
}

export async function POST(req: Request) {
  try {
    const body = await readJson<CompleteBody>(req, 900_000);
    if (!body) return json({ error: "Invalid request" }, 400);

    const token = verifyToken<SubmissionTokenPayload>(body.submissionToken);
    if (!token) return json({ error: "This submission session has expired. Please submit again." }, 401);
    const form = getForm(token.f);
    if (!form || body.formId !== form.id) return json({ error: "Invalid request" }, 400);

    const data = normalizeSupplierData(body.data);
    const errors = validateSupplierData(data);
    if (Object.keys(errors).length) return json({ error: "Please correct the highlighted fields.", errors }, 422);
    if (safeName(data.a1LegalName, "Unnamed Supplier") !== token.nm) {
      return json({ error: "The supplier name changed during submission. Please submit again." }, 409);
    }
    const signature = decodeSignature(body.signature);
    if (!signature) return json({ error: "Please sign the declaration.", errors: { signature: "Signature is required" } }, 422);

    const submittedAt = new Date(token.at);

    // What actually landed in SharePoint (don't trust the client's list)
    const children = await listChildren(token.ssi);
    if (children.some((c) => c.name.toLowerCase() === RECORD_FILE)) {
      return json({ submissionId: token.sid, submittedAt: submittedAt.toISOString(), alreadyCompleted: true });
    }
    const docs: (StoredDoc & { id: string })[] = [];
    for (const c of children) {
      if (!c.file) continue;
      const code = c.name.split(" - ")[0] as DocCode;
      if (DOC_CODES.includes(code)) docs.push({ id: c.id, code, name: c.name, size: c.size ?? 0, webUrl: c.webUrl });
    }
    docs.sort((a, b) => DOC_CODES.indexOf(a.code) - DOC_CODES.indexOf(b.code) || a.name.localeCompare(b.name));

    const counts: Partial<Record<DocCode, number>> = {};
    for (const d of docs) counts[d.code] = (counts[d.code] ?? 0) + 1;
    const docErrors = validateDocuments(data, counts);
    if (Object.keys(docErrors).length) {
      return json({ error: "Some documents did not finish uploading. Please try submitting again.", errors: docErrors }, 422);
    }

    // Company stamp image for the PDF
    let stamp: { bytes: Uint8Array; type: "png" | "jpg" } | null = null;
    const stampDoc = docs.find((d) => d.code === "STAMP");
    if (stampDoc) {
      const ext = fileExtension(stampDoc.name);
      const bytes = await downloadItem(stampDoc.id, 5 * 1024 * 1024);
      if (bytes) stamp = { bytes, type: ext === "png" ? "png" : "jpg" };
    }

    const pdf = await buildQuestionnairePdf({ form, data, submissionId: token.sid, submittedAt, docs, signaturePng: signature, stamp });
    const pdfItem = await uploadBytes(token.ssi, `Questionnaire - ${token.sid}.pdf`, pdf, "application/pdf", "replace");
    await uploadBytes(token.ssi, "Signature.png", signature, "image/png", "replace");

    // Excel register
    const ctx: RegisterContext = {
      form,
      data,
      submissionId: token.sid,
      submittedAt,
      supplierFolderUrl: token.sfu,
      submissionFolderUrl: token.ssu,
      pdfUrl: pdfItem.webUrl,
      docs,
    };
    let excelError: string | undefined;
    try {
      await appendRows(form, SUPPLIERS_TABLE, [supplierRow(ctx)]);
      await appendRows(form, DOCUMENTS_TABLE, documentRows(ctx));
    } catch (e) {
      excelError = e instanceof Error ? e.message : String(e);
      console.error("[submit/complete] Excel register update failed for", token.sid, e);
    }

    // JSON record (written last; its presence marks the submission as complete)
    const record = {
      submissionId: token.sid,
      company: form.companyName,
      formId: form.id,
      submittedAt: submittedAt.toISOString(),
      supplierFolder: token.nm,
      valueTier: valueTier(data),
      riskFlags: riskFlags(data),
      excelRegisterUpdated: !excelError,
      ...(excelError ? { excelError } : {}),
      data,
      documents: docs.map(({ code, name, size, webUrl }) => ({ code, name, size, webUrl })),
      questionnairePdf: pdfItem.webUrl,
      userAgent: req.headers.get("user-agent") ?? "",
    };
    await uploadBytes(token.ssi, RECORD_FILE, new TextEncoder().encode(JSON.stringify(record, null, 2)), "application/json", "replace");

    return json({ submissionId: token.sid, submittedAt: submittedAt.toISOString() });
  } catch (e) {
    return errorResponse(e, "submit/complete");
  }
}
