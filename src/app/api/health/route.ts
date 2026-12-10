import { json } from "@/lib/api";
import { missingEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Liveness + configuration check. Lists missing variable NAMES only, never values. */
export async function GET() {
  const missing = missingEnv();
  return json({ ok: missing.length === 0, missing }, missing.length ? 503 : 200);
}
