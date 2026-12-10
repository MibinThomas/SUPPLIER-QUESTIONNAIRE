/**
 * SharePoint/OneDrive-safe names. SharePoint rejects " * : < > ? / \ |,
 * leading/trailing spaces or dots, and some reserved names.
 */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d|desktop\.ini|forms|_vti_.*)$/i;

export function safeName(input: string, fallback = "Unnamed", maxLength = 100): string {
  let s = (input || "")
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/["*:<>?/\\|#%]/g, " ")
    .replace(/^~\$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (s.length > maxLength) s = s.slice(0, maxLength).replace(/[.\s]+$/g, "");
  if (!s || RESERVED.test(s)) s = fallback;
  return s;
}

/** Keep the extension, make the base name safe. */
export function safeFileName(original: string, prefix: string, maxLength = 150): string {
  const dot = original.lastIndexOf(".");
  const ext = dot > 0 ? original.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) : "";
  const base = safeName(dot > 0 ? original.slice(0, dot) : original, "file", maxLength - prefix.length - ext.length - 2);
  return ext ? `${prefix}${base}.${ext}` : `${prefix}${base}`;
}
