/**
 * Optional one-off provisioning: creates the SharePoint folders and Excel
 * registers for both companies and checks Graph access end to end.
 *   curl -X POST https://<app>/api/admin/setup -H "Authorization: Bearer $ADMIN_API_KEY"
 * Disabled (404) unless ADMIN_API_KEY is set.
 */
import { timingSafeEqual } from "node:crypto";
import { errorResponse, json } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { FORMS } from "@/lib/forms";
import { ensureFolderPath } from "@/lib/graph/drive";
import { ensureRegister } from "@/lib/graph/excel";

export const runtime = "nodejs";
export const maxDuration = 60;

function authorised(req: Request, key: string): boolean {
  const given = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(key);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(req: Request) {
  try {
    const env = getEnv();
    if (!env.adminApiKey) return json({ error: "Not found" }, 404);
    if (!authorised(req, env.adminApiKey)) return json({ error: "Unauthorised" }, 401);

    const results = [];
    for (const form of Object.values(FORMS)) {
      const folder = await ensureFolderPath(`${env.rootFolder}/${form.sharepointFolder}`);
      await ensureRegister(form);
      results.push({ form: form.id, folder: folder.webUrl, register: form.registerFileName });
    }
    return json({ ok: true, results });
  } catch (e) {
    return errorResponse(e, "admin/setup");
  }
}
