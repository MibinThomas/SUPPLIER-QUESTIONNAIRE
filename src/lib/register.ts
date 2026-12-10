/**
 * Column layout of the Excel supplier register. One workbook per company,
 * two tables:
 *   - "Suppliers" sheet / SupplierSubmissions table: one row per submission
 *   - "Documents" sheet / SupplierDocuments table: one row per uploaded file
 * The last columns of the Suppliers table are left blank for the internal
 * verification checks (page 4 of the questionnaire).
 */
import type { FormConfig } from "./forms";
import {
  DOC_SLOTS,
  FIELDS,
  displayValue,
  isDocRequired,
  normalizeIban,
  parseAmount,
  riskFlags,
  valueTier,
  type DocCode,
  type SupplierData,
} from "./questionnaire";

export interface StoredDoc {
  code: DocCode;
  name: string;
  size: number;
  webUrl: string;
}

export interface RegisterContext {
  form: FormConfig;
  data: SupplierData;
  submissionId: string;
  submittedAt: Date;
  supplierFolderUrl: string;
  submissionFolderUrl: string;
  pdfUrl: string;
  docs: StoredDoc[];
}

type Cell = string | number;

export const SUPPLIERS_SHEET = "Suppliers";
export const SUPPLIERS_TABLE = "SupplierSubmissions";
export const DOCUMENTS_SHEET = "Documents";
export const DOCUMENTS_TABLE = "SupplierDocuments";

const NUMERIC_KEYS = new Set(["b9AgreedPrice", "b10EstimatedTotal", "c1Changes"]);

function hyperlink(url: string, label: string): string {
  if (!url) return "";
  return `=HYPERLINK("${url.replace(/"/g, '""')}","${label.replace(/"/g, '""')}")`;
}

/** Prevent user text being interpreted as a formula (CSV/formula injection). */
function text(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

function fmtDate(d: Date): string {
  return d.toISOString().replace("T", " ").slice(0, 19);
}

const fieldColumns = FIELDS.filter((f) => f.key !== "fAccepted");

const INTERNAL_COLUMNS = [
  "Verification status",
  "Verified by",
  "Verification date",
  "Approved by",
  "Next re-verification due",
  "Internal notes",
];

export const SUPPLIER_HEADERS: string[] = [
  "Submission ID",
  "Submitted (UTC)",
  "Company",
  ...fieldColumns.map((f) => (f.code ? `${f.code} ${f.label}` : f.section === "F" ? `Declaration – ${f.label}` : f.label).replaceAll("{company}", "us")),
  ...DOC_SLOTS.map((s) => `${s.code} files`),
  "Missing required documents",
  "Value tier",
  "Risk flags",
  "Supplier folder",
  "Submission folder",
  "Questionnaire PDF",
  ...INTERNAL_COLUMNS,
];

export const DOCUMENT_HEADERS = ["Submission ID", "Submitted (UTC)", "Supplier", "Document code", "Document", "File name", "Size (KB)", "Link"];

export function supplierRow(ctx: RegisterContext): Cell[] {
  const { data, form } = ctx;
  const counts = new Map<DocCode, number>();
  for (const doc of ctx.docs) counts.set(doc.code, (counts.get(doc.code) ?? 0) + 1);
  const missing = DOC_SLOTS.filter((s) => isDocRequired(s.code, data) && !counts.get(s.code)).map((s) => s.code);

  const row: Cell[] = [
    ctx.submissionId,
    fmtDate(ctx.submittedAt),
    form.companyName,
    ...fieldColumns.map((f): Cell => {
      if (NUMERIC_KEYS.has(f.key)) {
        const n = f.key === "c1Changes" ? Number(data.c1Changes) : parseAmount(data[f.key] as string);
        return n === null || Number.isNaN(n) ? "" : n;
      }
      if (f.key === "b12Iban") return normalizeIban(data.b12Iban);
      if (f.key === "a8Trn") return data.a8Trn ? `'${data.a8Trn.replace(/[\s-]/g, "")}` : ""; // keep as text (15 digits)
      return text(displayValue(f, data, form));
    }),
    ...DOC_SLOTS.map((s) => counts.get(s.code) ?? 0),
    missing.join(", "),
    valueTier(data),
    riskFlags(data).join("; "),
    hyperlink(ctx.supplierFolderUrl, "Open supplier folder"),
    hyperlink(ctx.submissionFolderUrl, "Open submission"),
    hyperlink(ctx.pdfUrl, "Open PDF"),
    "New – pending verification",
    ...INTERNAL_COLUMNS.slice(1).map(() => ""),
  ];
  if (row.length !== SUPPLIER_HEADERS.length) throw new Error("Register column mismatch");
  return row;
}

export function documentRows(ctx: RegisterContext): Cell[][] {
  return ctx.docs.map((doc) => [
    ctx.submissionId,
    fmtDate(ctx.submittedAt),
    text(ctx.data.a1LegalName),
    doc.code,
    DOC_SLOTS.find((s) => s.code === doc.code)?.fileLabel ?? doc.code,
    text(doc.name),
    Math.max(1, Math.round(doc.size / 1024)),
    hyperlink(doc.webUrl, "Open"),
  ]);
}
