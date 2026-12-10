/** Browser-side chunked upload through /api/submit/upload. */

const CHUNK_UNIT = 320 * 1024;
const CHUNK_SIZE = CHUNK_UNIT * 12; // 3.75 MiB – below Vercel's 4.5 MB body limit

export class SubmitError extends Error {
  constructor(
    message: string,
    public errors?: Record<string, string>,
  ) {
    super(message);
  }
}

async function postWithRetry(url: string, init: RequestInit, attempts = 4): Promise<Response> {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status < 500 || i === attempts) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastError = e; // network blip
    }
    await new Promise((r) => setTimeout(r, 800 * 2 ** i));
  }
  throw lastError instanceof Error ? lastError : new Error("Network error");
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await postWithRetry(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; errors?: Record<string, string> };
  if (!res.ok) throw new SubmitError(json.error ?? `Request failed (${res.status})`, json.errors);
  return json;
}

export async function uploadFileInChunks(file: File, uploadToken: string, onProgress: (bytesSent: number) => void): Promise<void> {
  let start = 0;
  while (start < file.size) {
    const end = Math.min(start + CHUNK_SIZE, file.size);
    const res = await postWithRetry("/api/submit/upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "x-upload-token": uploadToken,
        "x-range-start": String(start),
      },
      body: file.slice(start, end),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string; done?: boolean };
    if (!res.ok) throw new SubmitError(json.error ?? `Upload of "${file.name}" failed`);
    start = end;
    onProgress(start);
  }
}
