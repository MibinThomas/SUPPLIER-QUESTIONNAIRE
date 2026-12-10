import "server-only";
import { getEnv } from "../env";

const GRAPH = "https://graph.microsoft.com/v1.0";

export class GraphError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(`Graph ${status} ${code}: ${message}`);
  }
}

/* ------------------------------------------------------------------ */
/* App-only token (client credentials), cached per serverless instance */
/* ------------------------------------------------------------------ */

let tokenCache: { token: string; expiresAt: number } | null = null;
let tokenPromise: Promise<string> | null = null;

async function fetchToken(): Promise<string> {
  const env = getEnv();
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    throw new GraphError(res.status, json.error ?? "token_error", (json.error_description ?? "Could not obtain access token").split("\r\n")[0]);
  }
  tokenCache = { token: json.access_token, expiresAt: Date.now() + ((json.expires_in ?? 3599) - 120) * 1000 };
  return json.access_token;
}

export async function getAccessToken(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.token;
  tokenPromise ??= fetchToken().finally(() => {
    tokenPromise = null;
  });
  return tokenPromise;
}

/* ------------------------------------------------------------------ */
/* Graph fetch with retry on throttling / transient errors             */
/* ------------------------------------------------------------------ */

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface GraphRequest {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  /** Statuses that should be returned as null instead of throwing (e.g. 404). */
  allow?: number[];
  /** Also retry on 409 (Excel workbook edit conflicts). */
  retryConflict?: boolean;
  raw?: boolean;
}

export async function graphFetch(path: string, req: GraphRequest = {}): Promise<Response | null> {
  const url = path.startsWith("https://") ? path : `${GRAPH}${path}`;
  const maxAttempts = 5;
  for (let attempt = 1; ; attempt++) {
    const token = await getAccessToken();
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...req.headers };
    let body = req.body;
    if (req.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(req.json);
    }
    const res = await fetch(url, { method: req.method ?? "GET", headers, body, cache: "no-store" });
    if (res.ok) return res;
    if (req.allow?.includes(res.status)) return null;

    const retriable = RETRY_STATUS.has(res.status) || (req.retryConflict && res.status === 409);
    if (res.status === 401 && attempt === 1) {
      tokenCache = null; // token may have been revoked/rotated
      continue;
    }
    if (retriable && attempt < maxAttempts) {
      const retryAfter = Number(res.headers.get("Retry-After"));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 20) * 1000 : Math.min(500 * 2 ** attempt, 8000);
      await res.body?.cancel().catch(() => undefined);
      await sleep(wait + Math.random() * 250);
      continue;
    }
    const err = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    throw new GraphError(res.status, err.error?.code ?? "error", err.error?.message ?? res.statusText);
  }
}

export async function graphJson<T>(path: string, req: GraphRequest = {}): Promise<T | null> {
  const res = await graphFetch(path, req);
  if (!res) return null;
  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

/** Encode a slash-separated drive path segment by segment. */
export function encodePath(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join("/");
}
