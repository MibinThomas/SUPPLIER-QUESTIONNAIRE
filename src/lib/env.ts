import "server-only";

export class ConfigError extends Error {}

export interface AppEnv {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  siteId?: string;
  hostname?: string;
  sitePath?: string;
  driveId?: string;
  driveName: string;
  rootFolder: string;
  signingSecret: string;
  adminApiKey?: string;
  maxFileBytes: number;
}

let cached: AppEnv | null = null;

/** Names of required variables that are missing (never returns values). */
export function missingEnv(): string[] {
  const e = process.env;
  const missing: string[] = [];
  for (const k of ["AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET", "UPLOAD_SIGNING_SECRET"]) {
    if (!e[k]?.trim()) missing.push(k);
  }
  if (!e.SHAREPOINT_SITE_ID?.trim() && !e.SHAREPOINT_HOSTNAME?.trim()) {
    missing.push("SHAREPOINT_HOSTNAME (or SHAREPOINT_SITE_ID)");
  }
  if (e.UPLOAD_SIGNING_SECRET && e.UPLOAD_SIGNING_SECRET.length < 24) missing.push("UPLOAD_SIGNING_SECRET (min 24 chars)");
  return missing;
}

export function getEnv(): AppEnv {
  if (cached) return cached;
  const missing = missingEnv();
  if (missing.length) throw new ConfigError(`Missing configuration: ${missing.join(", ")}`);
  const e = process.env;
  const maxMb = Number(e.MAX_FILE_MB || 50);
  cached = {
    tenantId: e.AZURE_TENANT_ID!.trim(),
    clientId: e.AZURE_CLIENT_ID!.trim(),
    clientSecret: e.AZURE_CLIENT_SECRET!.trim(),
    siteId: e.SHAREPOINT_SITE_ID?.trim() || undefined,
    // Accept "tenant.sharepoint.com" as well as "https://tenant.sharepoint.com/"
    hostname: e.SHAREPOINT_HOSTNAME?.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "") || undefined,
    sitePath: e.SHAREPOINT_SITE_PATH?.trim() || undefined,
    driveId: e.SHAREPOINT_DRIVE_ID?.trim() || undefined,
    driveName: e.SHAREPOINT_DRIVE_NAME?.trim() || "Documents",
    rootFolder: (e.SHAREPOINT_ROOT_FOLDER?.trim() || "Supplier Onboarding").replace(/^\/+|\/+$/g, ""),
    signingSecret: e.UPLOAD_SIGNING_SECRET!,
    adminApiKey: e.ADMIN_API_KEY?.trim() || undefined,
    maxFileBytes: (Number.isFinite(maxMb) && maxMb > 0 ? maxMb : 50) * 1024 * 1024,
  };
  return cached;
}
