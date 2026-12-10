/**
 * Step 2: receives one chunk (≤ ~3.75 MB, below Vercel's 4.5 MB request
 * limit) of an attached file and forwards it to the SharePoint upload
 * session named in the signed upload token.
 */
import { errorResponse, json, type UploadTokenPayload } from "@/lib/api";
import { CHUNK_UNIT, putChunk } from "@/lib/graph/drive";
import { verifyToken } from "@/lib/tokens";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_CHUNK = CHUNK_UNIT * 12; // 3.75 MiB

function isSharePointUrl(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && /\.sharepoint(-df)?\.(com|us|de|cn)$/i.test(url.hostname);
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const token = verifyToken<UploadTokenPayload>(req.headers.get("x-upload-token"));
    if (!token || !isSharePointUrl(token.u)) return json({ error: "Upload link expired. Please submit again." }, 401);

    const start = Number(req.headers.get("x-range-start"));
    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_CHUNK) return json({ error: "Chunk too large" }, 413);

    const chunk = new Uint8Array(await req.arrayBuffer());
    const len = chunk.byteLength;
    const end = start + len;
    const valid =
      Number.isInteger(start) &&
      start >= 0 &&
      start % CHUNK_UNIT === 0 &&
      len > 0 &&
      len <= MAX_CHUNK &&
      end <= token.s &&
      (end === token.s || len % CHUNK_UNIT === 0);
    if (!valid) return json({ error: "Invalid chunk" }, 400);

    const result = await putChunk(token.u, chunk, start, token.s);
    if (result.done) {
      return json({ done: true, item: { id: result.item.id, name: result.item.name, size: result.item.size } });
    }
    return json({ done: false, nextExpectedRanges: result.nextExpectedRanges });
  } catch (e) {
    return errorResponse(e, "submit/upload");
  }
}
