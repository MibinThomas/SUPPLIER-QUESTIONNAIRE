/**
 * Single source of truth for the Supplier VAT Compliance Questionnaire
 * (FTA Decision No. 13 of 2026). Shared by the browser form, the API routes,
 * the PDF generator and the Excel register.
 */
import type { FormConfig } from "./forms";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type SectionId = "H" | "A" | "B" | "C" | "D" | "E" | "F";
export type FieldKind = "text" | "textarea" | "choice" | "check" | "date" | "number" | "email" | "tel";
export type Tag = "M" | "C" | "";

export interface Option {
  value: string;
  label: string;
}

export interface FieldDef {
  key: keyof SupplierData;
  section: SectionId;
  code: string;
  tag: Tag;
  label: string; // may contain {company} / {short}
  kind: FieldKind;
  options?: Option[];
  max?: number;
  placeholder?: string;
  hint?: string;
}

export interface SupplierData {
  // Header
  supplierName: string;
  date: string;
  ourReference: string;
  // A. Supplier identification
  a1LegalName: string;
  a2LegalForm: "" | "company" | "individual";
  a3LicenceNo: string;
  a3IssuingAuthority: string;
  a4RegisteredAddress: string;
  a5OperatingAddress: string;
  a6BusinessActivity: string;
  a7VatRegistered: "" | "yes" | "no";
  a8Trn: string;
  a9RepName: string;
  a9RepPosition: string;
  a10RepPhone: string;
  a11RepEmail: string;
  a12RepAuthorised: "" | "yes" | "no";
  // B. Supply information
  b0SupplyType: "" | "goods" | "services" | "both";
  b1Description: string;
  b2Purpose: string;
  b3Role: "" | "actual" | "intermediary";
  b4SourceSupplier: string;
  b5Origin: string;
  b6Sourcing: string;
  b7Ownership: boolean;
  b8ServicePerformance: string;
  b9AgreedPrice: string;
  b10EstimatedTotal: string;
  b11PaymentMethod: "" | "bank" | "cheque" | "other";
  b11PaymentOther: string;
  b12Beneficiary: string;
  b12Bank: string;
  b12Iban: string;
  b13BeneficiarySame: "" | "yes" | "no";
  b14Reason: string;
  // C. Risk indicators
  c1Changes: string;
  c2MoreThanTwo: "" | "yes" | "no";
  c3Unusual: "" | "yes" | "no";
  c4Explanation: string;
  // D. Enhanced verification
  d1BankConfirmation: "" | "attached" | "na";
  // F. Declaration
  fName: string;
  fPosition: string;
  fDate: string;
  fAccepted: boolean;
}

export type Errors = Partial<Record<string, string>>;

/* ------------------------------------------------------------------ */
/* Sections & fields                                                   */
/* ------------------------------------------------------------------ */

export const SECTIONS: { id: SectionId; title: string; article?: string; note?: string }[] = [
  { id: "H", title: "Questionnaire details" },
  { id: "A", title: "A. Supplier identification", article: "Art. 3 – supplier" },
  { id: "B", title: "B. Supply information", article: "Art. 4 – supply" },
  {
    id: "C",
    title: "C. Risk indicators",
    article: "Art. 3 – risk indicators (conditional)",
    note: "Answer all items. A written explanation is required only if a risk indicator applies.",
  },
  {
    id: "D",
    title: "D. Enhanced verification – high-value suppliers",
    article: "Art. 3(4) – conditional",
    note: "Applies only if supplies from you to {short} exceeded, or are expected to exceed, AED 375,000 (excl. VAT) in the previous / next 12 months. {short} will tell you if this applies.",
  },
  { id: "E", title: "E. Supporting documents", article: "attach copies" },
  { id: "F", title: "F. Supplier declaration" },
];

const YES_NO: Option[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export const FIELDS: FieldDef[] = [
  { key: "supplierName", section: "H", code: "", tag: "M", label: "Supplier name", kind: "text", max: 200 },
  { key: "date", section: "H", code: "", tag: "M", label: "Date", kind: "date" },
  { key: "ourReference", section: "H", code: "", tag: "", label: "Our reference (PO / contract no.)", kind: "text", max: 120, hint: "If {short} gave you a PO or contract number" },

  { key: "a1LegalName", section: "A", code: "A1", tag: "M", label: "Full legal name", kind: "text", max: 200, hint: "Exactly as shown on the trade licence" },
  {
    key: "a2LegalForm", section: "A", code: "A2", tag: "M", label: "Legal form", kind: "choice",
    options: [
      { value: "company", label: "Company / Establishment" },
      { value: "individual", label: "Individual / Sole trader" },
    ],
  },
  { key: "a3LicenceNo", section: "A", code: "A3", tag: "M", label: "Trade licence no.", kind: "text", max: 100 },
  { key: "a3IssuingAuthority", section: "A", code: "A3", tag: "M", label: "Issuing authority", kind: "text", max: 150, placeholder: "e.g. Dubai DET, DMCC, ADDED" },
  { key: "a4RegisteredAddress", section: "A", code: "A4", tag: "M", label: "Registered address", kind: "textarea", max: 500 },
  { key: "a5OperatingAddress", section: "A", code: "A5", tag: "M", label: "Actual place of business / operating address", kind: "textarea", max: 500 },
  { key: "a6BusinessActivity", section: "A", code: "A6", tag: "M", label: "Business activity as stated on licence", kind: "text", max: 300 },
  { key: "a7VatRegistered", section: "A", code: "A7", tag: "M", label: "VAT registered in the UAE?", kind: "choice", options: YES_NO },
  { key: "a8Trn", section: "A", code: "A8", tag: "C", label: "TRN (15 digits)", kind: "text", max: 20, placeholder: "100XXXXXXXXXXXX" },
  { key: "a9RepName", section: "A", code: "A9", tag: "M", label: "Authorised representative – name", kind: "text", max: 150 },
  { key: "a9RepPosition", section: "A", code: "A9", tag: "M", label: "Authorised representative – position", kind: "text", max: 150 },
  { key: "a10RepPhone", section: "A", code: "A10", tag: "M", label: "Representative phone", kind: "tel", max: 30, placeholder: "+971 5X XXX XXXX" },
  { key: "a11RepEmail", section: "A", code: "A11", tag: "M", label: "Representative email", kind: "email", max: 200 },
  { key: "a12RepAuthorised", section: "A", code: "A12", tag: "M", label: "Is the representative named on the licence, or authorised by resolution / power of attorney?", kind: "choice", options: YES_NO },

  {
    key: "b0SupplyType", section: "B", code: "B1", tag: "M", label: "Nature of supply", kind: "choice",
    options: [
      { value: "goods", label: "Goods" },
      { value: "services", label: "Services" },
      { value: "both", label: "Goods and services" },
    ],
  },
  { key: "b1Description", section: "B", code: "B1", tag: "M", label: "Goods / services to be supplied to {company}", kind: "textarea", max: 2000 },
  { key: "b2Purpose", section: "B", code: "B2", tag: "M", label: "Commercial purpose of the transaction / why you are the supplier", kind: "textarea", max: 2000 },
  {
    key: "b3Role", section: "B", code: "B3", tag: "M", label: "Are you the actual supplier or manufacturer?", kind: "choice",
    options: [
      { value: "actual", label: "Yes, actual supplier / manufacturer" },
      { value: "intermediary", label: "No, intermediary / reseller" },
    ],
  },
  { key: "b4SourceSupplier", section: "B", code: "B4", tag: "C", label: "If intermediary: name of your source supplier", kind: "text", max: 200 },
  { key: "b5Origin", section: "B", code: "B5", tag: "M", label: "Goods: origin (country / manufacturer)", kind: "text", max: 200 },
  { key: "b6Sourcing", section: "B", code: "B6", tag: "M", label: "Goods: place of sourcing, delivery or collection", kind: "text", max: 300 },
  { key: "b7Ownership", section: "B", code: "B7", tag: "M", label: "Goods: we own the goods or have the right to sell them", kind: "check" },
  { key: "b8ServicePerformance", section: "B", code: "B8", tag: "C", label: "Services: how and where the services will be performed", kind: "textarea", max: 1000 },
  { key: "b9AgreedPrice", section: "B", code: "B9", tag: "M", label: "Agreed price (AED, excl. VAT)", kind: "number" },
  { key: "b10EstimatedTotal", section: "B", code: "B10", tag: "M", label: "Est. total supplies to us, next 12 months (AED)", kind: "number" },
  {
    key: "b11PaymentMethod", section: "B", code: "B11", tag: "M", label: "Payment method", kind: "choice",
    options: [
      { value: "bank", label: "Bank transfer" },
      { value: "cheque", label: "Cheque" },
      { value: "other", label: "Other" },
    ],
  },
  { key: "b11PaymentOther", section: "B", code: "B11", tag: "C", label: "Other payment method – please specify", kind: "text", max: 200 },
  { key: "b12Beneficiary", section: "B", code: "B12", tag: "M", label: "Payment beneficiary name", kind: "text", max: 200 },
  { key: "b12Bank", section: "B", code: "B12", tag: "M", label: "Bank", kind: "text", max: 200 },
  { key: "b12Iban", section: "B", code: "B12", tag: "M", label: "IBAN", kind: "text", max: 42, placeholder: "AE07 0331 2345 6789 0123 456" },
  { key: "b13BeneficiarySame", section: "B", code: "B13", tag: "M", label: "Is the payment beneficiary the same as the supplier named in A1?", kind: "choice", options: YES_NO },
  { key: "b14Reason", section: "B", code: "B14", tag: "C", label: "If No – reason", kind: "textarea", max: 1000 },

  { key: "c1Changes", section: "C", code: "C1", tag: "M", label: "Number of changes to registered address or key employees in the last 12 months", kind: "number" },
  { key: "c2MoreThanTwo", section: "C", code: "C2", tag: "M", label: "Was it more than two changes in the last 12 months?", kind: "choice", options: YES_NO },
  { key: "c3Unusual", section: "C", code: "C3", tag: "M", label: "Is this transaction unusual or disproportionate in volume, value or nature compared with your size and trading history?", kind: "choice", options: YES_NO },
  { key: "c4Explanation", section: "C", code: "C4", tag: "C", label: "If Yes to C2 or C3, explain (including any unusual payment or supply arrangement)", kind: "textarea", max: 2000 },

  {
    key: "d1BankConfirmation", section: "D", code: "D1", tag: "C",
    label: "Written confirmation from a bank authorised in the UAE that you hold a bank account, with no relevant reservations or conditions",
    kind: "choice",
    options: [
      { value: "attached", label: "Attached" },
      { value: "na", label: "Not applicable (confirmed by {short})" },
    ],
  },

  { key: "fName", section: "F", code: "", tag: "M", label: "Name", kind: "text", max: 150 },
  { key: "fPosition", section: "F", code: "", tag: "M", label: "Position", kind: "text", max: 150 },
  { key: "fDate", section: "F", code: "", tag: "M", label: "Date", kind: "date" },
  { key: "fAccepted", section: "F", code: "", tag: "M", label: "I agree to the declaration above", kind: "check" },
];

export const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<keyof SupplierData, FieldDef>;

export function declarationText(form: FormConfig): string {
  return (
    `I confirm that I am authorised to sign for the supplier, that the information and documents provided are true and complete, ` +
    `and that I will notify ${form.companyName} promptly of any material change. I understand that ${form.shortName} may verify ` +
    `this information independently, including by site visit or electronic means.`
  );
}

export function brandText(text: string, form: FormConfig): string {
  return text.replaceAll("{company}", form.companyName).replaceAll("{short}", form.shortName);
}

/* ------------------------------------------------------------------ */
/* Supporting documents (Section E)                                    */
/* ------------------------------------------------------------------ */

export type DocCode = "E1" | "E2" | "E3" | "E4" | "E5" | "E6" | "E7" | "E8" | "E9" | "STAMP";

export interface DocSlot {
  code: DocCode;
  tag: string;
  label: string;
  article?: string;
  /** Short label used in file names. */
  fileLabel: string;
  imagesOnly?: boolean;
}

export const DOC_SLOTS: DocSlot[] = [
  { code: "E1", tag: "M", label: "Valid trade licence showing licensed activities", article: "Art. 3, 4", fileLabel: "Trade licence" },
  { code: "E2", tag: "C", label: "VAT registration certificate showing TRN (if VAT registered)", article: "Art. 3", fileLabel: "VAT certificate" },
  { code: "E3", tag: "M – companies", label: "Incorporation / registration documents and evidence of authorised signatory (e.g. MOA, resolution, POA)", article: "Art. 3", fileLabel: "Incorporation and signatory" },
  { code: "E4", tag: "M – individuals", label: "Valid Emirates ID or passport", article: "Art. 3", fileLabel: "Emirates ID or passport" },
  { code: "E5", tag: "M", label: "Valid ID of the representative signing this form", article: "Art. 3", fileLabel: "Representative ID" },
  { code: "E6", tag: "M", label: "Evidence of place of business, e.g. Ejari / tenancy or utility bill matching A5", article: "Art. 3", fileLabel: "Place of business evidence" },
  { code: "E7", tag: "M", label: "Evidence of the supply: PO, quotation, contract, invoice or delivery note (as available)", article: "Art. 4, 5", fileLabel: "Supply evidence" },
  { code: "E8", tag: "C – goods", label: "Origin / ownership evidence if you are not the manufacturer (purchase invoice or customs document)", article: "Art. 4", fileLabel: "Origin or ownership evidence" },
  { code: "E9", tag: "C", label: "Bank confirmation letter – see Section D", article: "Art. 3(4)", fileLabel: "Bank confirmation letter" },
  { code: "STAMP", tag: "Optional", label: "Company stamp (PNG or JPG image) – printed on the questionnaire copy", fileLabel: "Company stamp", imagesOnly: true },
];

export const DOC_CODES = DOC_SLOTS.map((d) => d.code);

export const ALLOWED_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "webp", "heic", "heif", "tif", "tiff", "doc", "docx", "xls", "xlsx"];
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg"];
export const MAX_FILES_PER_SLOT = 10;
export const MAX_FILES_TOTAL = 40;

const isGoods = (d: SupplierData) => d.b0SupplyType === "goods" || d.b0SupplyType === "both";
const isServices = (d: SupplierData) => d.b0SupplyType === "services" || d.b0SupplyType === "both";

/** Whether a document slot is required given the answers. */
export function isDocRequired(code: DocCode, d: SupplierData): boolean {
  switch (code) {
    case "E1":
    case "E5":
    case "E6":
    case "E7":
      return true;
    case "E2":
      return d.a7VatRegistered === "yes";
    case "E3":
      return d.a2LegalForm === "company";
    case "E4":
      return d.a2LegalForm === "individual";
    case "E8":
      return isGoods(d) && d.b3Role === "intermediary";
    case "E9":
      return d.d1BankConfirmation === "attached";
    default:
      return false;
  }
}

export function fileExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function validateDocuments(d: SupplierData, counts: Partial<Record<DocCode, number>>): Errors {
  const errors: Errors = {};
  for (const slot of DOC_SLOTS) {
    if (isDocRequired(slot.code, d) && !(counts[slot.code] ?? 0)) {
      errors[`doc:${slot.code}`] = `Please attach: ${slot.label}`;
    }
  }
  return errors;
}

/* ------------------------------------------------------------------ */
/* Defaults & normalisation                                            */
/* ------------------------------------------------------------------ */

export function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function emptySupplierData(): SupplierData {
  const today = todayISO();
  const data = {} as Record<string, unknown>;
  for (const f of FIELDS) data[f.key] = f.kind === "check" ? false : "";
  data.date = today;
  data.fDate = today;
  return data as unknown as SupplierData;
}

/** Build a clean SupplierData from untrusted input: known keys only, trimmed, length-capped, enums checked. */
export function normalizeSupplierData(input: unknown): SupplierData {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out = emptySupplierData() as unknown as Record<string, unknown>;
  for (const f of FIELDS) {
    const raw = src[f.key];
    if (f.kind === "check") {
      out[f.key] = raw === true;
      continue;
    }
    let v = typeof raw === "string" ? raw : typeof raw === "number" ? String(raw) : "";
    v = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    v = f.kind === "textarea" ? v.trim() : v.replace(/\s+/g, " ").trim();
    v = v.slice(0, f.max ?? (f.kind === "textarea" ? 2000 : 300));
    if (f.kind === "choice" && f.options && !f.options.some((o) => o.value === v)) v = "";
    if (f.kind === "date" && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) v = "";
    out[f.key] = v;
  }
  return out as unknown as SupplierData;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export function parseAmount(v: string): number | null {
  const s = v.replace(/[,\s]/g, "").replace(/^AED/i, "");
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Number(s);
}

export function normalizeIban(v: string): string {
  return v.replace(/\s+/g, "").toUpperCase();
}

export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  if (iban.startsWith("AE") && iban.length !== 23) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const n = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of n) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[\d\s()-]{7,20}$/;

/** Returns errors keyed by field key. Empty object = valid. */
export function validateSupplierData(d: SupplierData): Errors {
  const e: Errors = {};
  const req = (k: keyof SupplierData, msg = "This field is required") => {
    const v = d[k];
    if (typeof v === "string" ? !v.trim() : !v) e[k] = msg;
  };
  const choose = (k: keyof SupplierData) => req(k, "Please select an option");

  // Header
  req("supplierName");
  req("date");

  // A
  req("a1LegalName");
  choose("a2LegalForm");
  req("a3LicenceNo");
  req("a3IssuingAuthority");
  req("a4RegisteredAddress");
  req("a5OperatingAddress", "Enter your operating address, or use “Same as registered address”");
  req("a6BusinessActivity");
  choose("a7VatRegistered");
  if (d.a7VatRegistered === "yes") {
    const trn = d.a8Trn.replace(/[\s-]/g, "");
    if (!trn) e.a8Trn = "TRN is required when VAT registered";
    else if (!/^\d{15}$/.test(trn)) e.a8Trn = "TRN must be exactly 15 digits";
  }
  req("a9RepName");
  req("a9RepPosition");
  req("a10RepPhone");
  if (d.a10RepPhone && !PHONE_RE.test(d.a10RepPhone)) e.a10RepPhone = "Enter a valid phone number";
  req("a11RepEmail");
  if (d.a11RepEmail && !EMAIL_RE.test(d.a11RepEmail)) e.a11RepEmail = "Enter a valid email address";
  choose("a12RepAuthorised");

  // B
  choose("b0SupplyType");
  req("b1Description");
  req("b2Purpose");
  choose("b3Role");
  if (d.b3Role === "intermediary") req("b4SourceSupplier", "Name your source supplier");
  if (isGoods(d)) {
    req("b5Origin");
    req("b6Sourcing");
    if (!d.b7Ownership) e.b7Ownership = "Please confirm ownership / right to sell";
  }
  if (isServices(d)) req("b8ServicePerformance");
  for (const k of ["b9AgreedPrice", "b10EstimatedTotal"] as const) {
    const n = parseAmount(d[k]);
    if (n === null) e[k] = "This field is required";
    else if (Number.isNaN(n)) e[k] = "Enter an amount in AED, e.g. 25000 or 25,000.50";
  }
  choose("b11PaymentMethod");
  if (d.b11PaymentMethod === "other") req("b11PaymentOther", "Please specify the payment method");
  req("b12Beneficiary");
  req("b12Bank");
  req("b12Iban");
  if (d.b12Iban && !isValidIban(d.b12Iban)) e.b12Iban = "Enter a valid IBAN (UAE IBANs are 23 characters, starting AE)";
  choose("b13BeneficiarySame");
  if (d.b13BeneficiarySame === "no") req("b14Reason", "Explain why the beneficiary differs");

  // C
  const c1 = d.c1Changes.trim();
  if (!c1) e.c1Changes = "Enter a number (0 if none)";
  else if (!/^\d{1,3}$/.test(c1)) e.c1Changes = "Enter a whole number";
  choose("c2MoreThanTwo");
  if (!e.c1Changes && d.c2MoreThanTwo) {
    const more = Number(c1) > 2;
    if (more && d.c2MoreThanTwo === "no") e.c2MoreThanTwo = "C1 reports more than two changes – this should be Yes";
    if (!more && d.c2MoreThanTwo === "yes") e.c2MoreThanTwo = "C1 reports two or fewer changes – this should be No";
  }
  choose("c3Unusual");
  if (d.c2MoreThanTwo === "yes" || d.c3Unusual === "yes") req("c4Explanation", "An explanation is required when C2 or C3 is Yes");

  // D
  choose("d1BankConfirmation");

  // F
  req("fName");
  req("fPosition");
  req("fDate");
  if (!d.fAccepted) e.fAccepted = "You must accept the declaration to submit";

  return e;
}

/* ------------------------------------------------------------------ */
/* Display helpers & internal risk summary                             */
/* ------------------------------------------------------------------ */

export function displayValue(f: FieldDef, d: SupplierData, form: FormConfig): string {
  const v = d[f.key];
  if (f.kind === "check") return v ? "Confirmed" : "Not confirmed";
  if (typeof v !== "string" || !v) return "";
  if (f.kind === "choice") return brandText(f.options?.find((o) => o.value === v)?.label ?? v, form);
  if (f.key === "b12Iban") return normalizeIban(v).replace(/(.{4})/g, "$1 ").trim();
  if (f.key === "b9AgreedPrice" || f.key === "b10EstimatedTotal") {
    const n = parseAmount(v);
    if (n !== null && !Number.isNaN(n)) return `AED ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  }
  return v;
}

/** Whether a field applies given the answers (used to hide / mark N/A). */
export function isFieldApplicable(key: keyof SupplierData, d: SupplierData): boolean {
  switch (key) {
    case "a8Trn":
      return d.a7VatRegistered === "yes";
    case "b4SourceSupplier":
      return d.b3Role === "intermediary";
    case "b5Origin":
    case "b6Sourcing":
    case "b7Ownership":
      return isGoods(d);
    case "b8ServicePerformance":
      return isServices(d);
    case "b11PaymentOther":
      return d.b11PaymentMethod === "other";
    case "b14Reason":
      return d.b13BeneficiarySame === "no";
    case "c4Explanation":
      return d.c2MoreThanTwo === "yes" || d.c3Unusual === "yes";
    default:
      return true;
  }
}

export const ENHANCED_THRESHOLD = 375_000;

/** Value tier per Art. 6 / Art. 3(4), for the internal register. */
export function valueTier(d: SupplierData): string {
  const price = parseAmount(d.b9AgreedPrice) ?? 0;
  const total = parseAmount(d.b10EstimatedTotal) ?? 0;
  if (total > ENHANCED_THRESHOLD || d.d1BankConfirmation === "attached") return "Enhanced (> AED 375,000)";
  if (price < 10_000 && total <= 100_000) return "Small-value exception candidate (Art. 6)";
  return "Standard";
}

/** Risk indicators for internal review (not shown to the supplier). */
export function riskFlags(d: SupplierData): string[] {
  const flags: string[] = [];
  if (d.c2MoreThanTwo === "yes") flags.push("More than two address / key-employee changes");
  if (d.c3Unusual === "yes") flags.push("Unusual or disproportionate transaction");
  if (d.b13BeneficiarySame === "no") flags.push("Payee differs from supplier");
  if (d.b3Role === "intermediary") flags.push("Intermediary / reseller");
  if (d.b11PaymentMethod && d.b11PaymentMethod !== "bank") flags.push("Payment not by bank transfer");
  if (d.a7VatRegistered === "no") flags.push("Not VAT registered");
  if (d.a12RepAuthorised === "no") flags.push("Representative authority not evidenced");
  if ((parseAmount(d.b10EstimatedTotal) ?? 0) > ENHANCED_THRESHOLD && d.d1BankConfirmation === "na")
    flags.push("Est. supplies > AED 375,000 but bank confirmation marked N/A");
  return flags;
}
