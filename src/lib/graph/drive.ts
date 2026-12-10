import "server-only";
import { getEnv } from "../env";
import { encodePath, graphFetch, graphJson, GraphError } from "./client";

export interface DriveItem {
  id: string;
  name: string;
  size?: number;
  webUrl: string;
  folder?: { childCount: number };
  file?: { mimeType?: string };
  createdDateTime?: string;
}

/* ------------------------------------------------------------------ */
/* Site & drive resolution (cached per instance)                       */
/* ------------------------------------------------------------------ */

let driveIdPromise: Promise<string> | null = null;

async function resolveDriveId(): Promise<string> {
  const env = getEnv();
  if (env.driveId) return env.driveId;

  let siteId = env.siteId;
  if (!siteId) {
    // Empty or "/" site path = the tenant's root site (e.g. https://tenant.sharepoint.com/Finance/...)
    const sitePath = (env.sitePath ?? "").replace(/^\/+|\/+$/g, "");
    const site = await graphJson<{ id: string }>(
      sitePath ? `/sites/${env.hostname}:${encodeURI("/" + sitePath)}` : `/sites/${env.hostname}`,
    );
    if (!site) throw new Error("SharePoint site not found");
    siteId = site.id;
  }
  const drives = await graphJson<{ value: { id: string; name: string; webUrl: string }[] }>(
    `/sites/${encodeURIComponent(siteId)}/drives?$select=id,name,webUrl`,
  );
  const wanted = env.driveName.toLowerCase();
  const drive =
    drives?.value.find((d) => d.name.toLowerCase() === wanted) ??
    drives?.value.find((d) => decodeURIComponent(d.webUrl.split("/").pop() ?? "").toLowerCase() === wanted) ??
    (wanted === "documents" ? drives?.value.find((d) => /shared documents$/i.test(decodeURIComponent(d.webUrl))) : undefined);
  if (!drive) {
    throw new Error(`Document library "${env.driveName}" not found. Available: ${drives?.value.map((d) => d.name).join(", ")}`);
  }
  return drive.id;
}

export async function getDriveId(): Promise<string> {
  driveIdPromise ??= resolveDriveId().catch((e) => {
    driveIdPromise = null;
    throw e;
  });
  return driveIdPromise;
}

/* ------------------------------------------------------------------ */
/* Folders                                                             */
/* ------------------------------------------------------------------ */

export async function getItemByPath(path: string): Promise<DriveItem | null> {
  const d = await getDriveId();
  return graphJson<DriveItem>(`/drives/${d}/root:/${encodePath(path)}`, { allow: [404] });
}

export async function getChildByName(parentId: string, name: string): Promise<DriveItem | null> {
  const d = await getDriveId();
  return graphJson<DriveItem>(`/drives/${d}/items/${parentId}:/${encodeURIComponent(name)}`, { allow: [404] });
}

/**
 * Return the existing child folder with this name (SharePoint matches names
 * case-insensitively) or create it. Safe under concurrent calls.
 */
export async function ensureChildFolder(parentId: string, name: string): Promise<DriveItem> {
  const existing = await getChildByName(parentId, name);
  if (existing) {
    if (!existing.folder) throw new Error(`"${name}" exists but is not a folder`);
    return existing;
  }
  const d = await getDriveId();
  try {
    const created = await graphJson<DriveItem>(`/drives/${d}/items/${parentId}/children`, {
      method: "POST",
      json: { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" },
    });
    return created!;
  } catch (e) {
    if (e instanceof GraphError && e.status === 409) {
      const raced = await getChildByName(parentId, name);
      if (raced?.folder) return raced;
    }
    throw e;
  }
}

const folderCache = new Map<string, DriveItem>();

/** Ensure a slash-separated folder path exists under the drive root. */
export async function ensureFolderPath(path: string): Promise<DriveItem> {
  const cached = folderCache.get(path.toLowerCase());
  if (cached) return cached;
  const d = await getDriveId();
  let current = (await graphJson<DriveItem>(`/drives/${d}/root`))!;
  for (const segment of path.split("/").filter(Boolean)) {
    current = await ensureChildFolder(current.id, segment);
  }
  folderCache.set(path.toLowerCase(), current);
  return current;
}

export async function listChildren(folderId: string): Promise<DriveItem[]> {
  const d = await getDriveId();
  const items: DriveItem[] = [];
  let next: string | undefined = `/drives/${d}/items/${folderId}/children?$top=200&$select=id,name,size,webUrl,file,folder`;
  while (next) {
    const page: { value: DriveItem[]; "@odata.nextLink"?: string } | null = await graphJson(next);
    items.push(...(page?.value ?? []));
    next = page?.["@odata.nextLink"];
  }
  return items;
}

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

const SIMPLE_UPLOAD_LIMIT = 4 * 1024 * 1024;
export const CHUNK_UNIT = 320 * 1024; // Graph requires chunk sizes in multiples of 320 KiB

/** Create a resumable upload session. The returned URL is pre-authenticated. */
export async function createUploadSession(parentId: string, fileName: string, conflict: "rename" | "fail" | "replace" = "rename") {
  const d = await getDriveId();
  const session = await graphJson<{ uploadUrl: string; expirationDateTime: string }>(
    `/drives/${d}/items/${parentId}:/${encodeURIComponent(fileName)}:/createUploadSession`,
    { method: "POST", json: { item: { "@microsoft.graph.conflictBehavior": conflict } } },
  );
  return session!;
}

/** Upload a server-generated file (any size) into a folder. */
export async function uploadBytes(
  parentId: string,
  fileName: string,
  bytes: Uint8Array,
  contentType: string,
  conflict: "rename" | "fail" | "replace" = "rename",
): Promise<DriveItem> {
  const d = await getDriveId();
  if (bytes.byteLength <= SIMPLE_UPLOAD_LIMIT) {
    const item = await graphJson<DriveItem>(
      `/drives/${d}/items/${parentId}:/${encodeURIComponent(fileName)}:/content?@microsoft.graph.conflictBehavior=${conflict}`,
      { method: "PUT", body: bytes as unknown as BodyInit, headers: { "Content-Type": contentType } },
    );
    return item!;
  }
  const { uploadUrl } = await createUploadSession(parentId, fileName, conflict);
  const chunk = CHUNK_UNIT * 10;
  let result: DriveItem | null = null;
  for (let start = 0; start < bytes.byteLength; start += chunk) {
    const end = Math.min(start + chunk, bytes.byteLength);
    const res = await putChunk(uploadUrl, bytes.subarray(start, end), start, bytes.byteLength);
    if (res.done) result = res.item;
  }
  if (!result) throw new Error("Upload did not complete");
  return result;
}

/**
 * PUT one chunk to a pre-authenticated upload URL. No Authorization header
 * is sent (Graph rejects it on upload URLs).
 */
export async function putChunk(
  uploadUrl: string,
  chunk: Uint8Array,
  start: number,
  total: number,
): Promise<{ done: true; item: DriveItem } | { done: false; nextExpectedRanges: string[] }> {
  const end = start + chunk.byteLength - 1;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Range": `bytes ${start}-${end}/${total}` },
      body: chunk as unknown as BodyInit,
      cache: "no-store",
    });
    if (res.status === 200 || res.status === 201) return { done: true, item: (await res.json()) as DriveItem };
    if (res.status === 202) {
      const j = (await res.json()) as { nextExpectedRanges?: string[] };
      return { done: false, nextExpectedRanges: j.nextExpectedRanges ?? [] };
    }
    if ([429, 500, 502, 503, 504].includes(res.status) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
      continue;
    }
    const err = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    throw new GraphError(res.status, err.error?.code ?? "upload_error", err.error?.message ?? res.statusText);
  }
}

export async function downloadItem(itemId: string, maxBytes: number): Promise<Uint8Array | null> {
  const d = await getDriveId();
  const res = await graphFetch(`/drives/${d}/items/${itemId}/content`, { allow: [404] });
  if (!res) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  return buf.byteLength <= maxBytes ? buf : null;
}
