import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import type { FormConfig } from "./forms";
import {
  DOC_SLOTS,
  FIELDS,
  SECTIONS,
  brandText,
  declarationText,
  displayValue,
  isDocRequired,
  isFieldApplicable,
  type SupplierData,
} from "./questionnaire";
import type { StoredDoc } from "./register";

export interface PdfInput {
  form: FormConfig;
  data: SupplierData;
  submissionId: string;
  submittedAt: Date;
  docs: Pick<StoredDoc, "code" | "name">[];
  signaturePng: Uint8Array | null;
  stamp: { bytes: Uint8Array; type: "png" | "jpg" } | null;
}

const A4 = { w: 595.28, h: 841.89 };
const M = 40; // margin
const CONTENT_W = A4.w - M * 2;
const FOOTER_H = 30;

function hex(c: string): RGB {
  const n = parseInt(c.replace("#", ""), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Standard PDF fonts only support WinAnsi; replace anything else. */
function winAnsi(s: string): string {
  return s
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐‑‒]/g, "-")
    .replace(/\t/g, " ")
    .replace(/[^\n\x20-\x7E\xA0-\xFF–—•…€]/g, "?");
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of winAnsi(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      // Break very long words
      let w = word;
      while (font.widthOfTextAtSize(w, size) > maxWidth) {
        let i = w.length - 1;
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > maxWidth) i--;
        lines.push(w.slice(0, i));
        w = w.slice(i);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

export async function buildQuestionnairePdf(input: PdfInput): Promise<Uint8Array> {
  const { form, data } = input;
  const doc = await PDFDocument.create();
  doc.setTitle(`${form.companyName} – Supplier VAT Compliance Questionnaire – ${data.a1LegalName}`);
  doc.setSubject(`Submission ${input.submissionId}`);
  doc.setProducer("Supplier Onboarding");
  doc.setCreationDate(input.submittedAt);

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const primary = hex(form.theme.primary);
  const accent = hex(form.theme.accent);
  const tint = hex(form.theme.tint);
  const border = hex(form.theme.border);
  const ink = rgb(0.13, 0.13, 0.15);
  const muted = rgb(0.42, 0.42, 0.46);
  const white = rgb(1, 1, 1);

  let page: PDFPage = doc.addPage([A4.w, A4.h]);
  let y = A4.h - M;

  const newPage = () => {
    page = doc.addPage([A4.w, A4.h]);
    y = A4.h - M;
  };
  const ensure = (h: number) => {
    if (y - h < M + FOOTER_H) newPage();
  };
  const textAt = (s: string, x: number, yy: number, font: PDFFont, size: number, color: RGB = ink) =>
    page.drawText(winAnsi(s), { x, y: yy, font, size, color });

  /* Title band */
  const bandH = 64;
  page.drawRectangle({ x: M, y: y - bandH, width: CONTENT_W, height: bandH, color: primary });
  page.drawRectangle({ x: M, y: y - bandH - 4, width: CONTENT_W, height: 4, color: accent });
  const title = form.companyName.toUpperCase();
  let ts = 18;
  while (bold.widthOfTextAtSize(title, ts) > CONTENT_W - 20) ts--;
  textAt(title, M + (CONTENT_W - bold.widthOfTextAtSize(title, ts)) / 2, y - 28, bold, ts, white);
  const sub = "SUPPLIER VAT COMPLIANCE QUESTIONNAIRE";
  textAt(sub, M + (CONTENT_W - bold.widthOfTextAtSize(sub, 10.5)) / 2, y - 48, bold, 10.5, white);
  y -= bandH + 16;

  /* Intro note */
  const intro =
    "Collected to meet FTA Decision No. 13 of 2026 (verification of the validity and integrity of supplies before input tax is deducted; effective 1 October 2026). Submitted online.";
  const introLines = wrap(intro, regular, 8, CONTENT_W - 16);
  const introH = introLines.length * 10.5 + 10;
  page.drawRectangle({ x: M, y: y - introH, width: CONTENT_W, height: introH, color: tint, borderColor: border, borderWidth: 0.6 });
  introLines.forEach((l, i) => textAt(l, M + 8, y - 13 - i * 10.5, regular, 8, muted));
  y -= introH + 12;

  /* Submission meta */
  const meta: [string, string][] = [
    ["Submission ID", input.submissionId],
    ["Submitted (UTC)", input.submittedAt.toISOString().replace("T", " ").slice(0, 16)],
  ];
  meta.forEach(([k, v], i) => {
    const x = M + i * (CONTENT_W / 2);
    textAt(k, x, y, bold, 7.5, muted);
    textAt(v, x, y - 11, regular, 9.5);
  });
  y -= 26;

  /* Field rows */
  const LABEL_W = 210;
  const VALUE_X = M + LABEL_W + 10;
  const VALUE_W = CONTENT_W - LABEL_W - 16;

  const sectionHeader = (title: string, article?: string) => {
    ensure(40);
    y -= 6;
    page.drawRectangle({ x: M, y: y - 20, width: CONTENT_W, height: 20, color: primary });
    page.drawRectangle({ x: M, y: y - 20, width: 4, height: 20, color: accent });
    textAt(title.toUpperCase(), M + 12, y - 14, bold, 9.5, white);
    if (article) {
      const aw = italic.widthOfTextAtSize(winAnsi(article), 7.5);
      textAt(article, M + CONTENT_W - aw - 8, y - 13.5, italic, 7.5, white);
    }
    y -= 26;
  };

  const row = (code: string, tag: string, label: string, value: string, na = false) => {
    const labelText = `${code ? code + " " : ""}${label}`;
    const labelLines = wrap(labelText, bold, 7.8, LABEL_W - 4);
    const tagText = tag ? `[${tag}]` : "";
    const tagW = tagText ? bold.widthOfTextAtSize(winAnsi(tagText), 6.5) : 0;
    const lastW = bold.widthOfTextAtSize(labelLines[labelLines.length - 1], 7.8);
    const tagInline = !tagText || lastW + 6 + tagW <= LABEL_W;
    const labelH = labelLines.length * 10 + (tagInline ? 0 : 9);
    const valueLines = wrap(na ? "Not applicable" : value || "—", na ? italic : regular, 9, VALUE_W);
    const h = Math.max(labelH, valueLines.length * 11.5) + 8;
    ensure(h);
    labelLines.forEach((l, i) => textAt(l, M + 4, y - 10 - i * 10, bold, 7.8, ink));
    if (tagText) {
      const ty = tagInline ? y - 10 - (labelLines.length - 1) * 10 : y - 10 - labelLines.length * 10 + 1;
      const tx = tagInline ? M + 4 + lastW + 5 : M + 4;
      textAt(tagText, tx, ty, bold, 6.5, primary);
    }
    valueLines.forEach((l, i) => textAt(l, VALUE_X, y - 10 - i * 11.5, na ? italic : regular, 9, na || !value ? muted : ink));
    y -= h;
    page.drawLine({ start: { x: M, y: y + 2 }, end: { x: M + CONTENT_W, y: y + 2 }, thickness: 0.4, color: border });
  };

  for (const section of SECTIONS) {
    if (section.id === "E" || section.id === "F") continue;
    sectionHeader(section.title, section.article);
    if (section.note) {
      const lines = wrap(brandText(section.note, form), italic, 7.5, CONTENT_W - 8);
      ensure(lines.length * 9.5 + 4);
      lines.forEach((l, i) => textAt(l, M + 4, y - 8 - i * 9.5, italic, 7.5, muted));
      y -= lines.length * 9.5 + 6;
    }
    for (const f of FIELDS.filter((x) => x.section === section.id)) {
      const applicable = isFieldApplicable(f.key, data);
      row(f.code, f.tag, brandText(f.label, form), displayValue(f, data, form), !applicable);
    }
  }

  /* Section E */
  const eSection = SECTIONS.find((s) => s.id === "E")!;
  sectionHeader("E. Supporting documents checklist", eSection.article);
  for (const slot of DOC_SLOTS) {
    const files = input.docs.filter((d) => d.code === slot.code).map((d) => d.name);
    const required = isDocRequired(slot.code, data);
    const value = files.length ? files.map((n) => `• ${n}`).join("\n") : required ? "NOT PROVIDED" : "Not provided (not required)";
    row(slot.code === "STAMP" ? "" : slot.code, slot.tag, `${slot.label}${slot.article ? ` (${slot.article})` : ""}`, value);
  }

  /* Section F */
  sectionHeader("F. Supplier declaration");
  const decl = wrap(declarationText(form), regular, 8.5, CONTENT_W - 16);
  const declH = decl.length * 11 + 12;
  ensure(declH + 10);
  page.drawRectangle({ x: M, y: y - declH, width: CONTENT_W, height: declH, color: tint, borderColor: border, borderWidth: 0.6 });
  decl.forEach((l, i) => textAt(l, M + 8, y - 14 - i * 11, regular, 8.5));
  y -= declH + 8;
  row("", "", "Declaration accepted", data.fAccepted ? "Yes – accepted electronically" : "No");
  row("", "", "Name", data.fName);
  row("", "", "Position", data.fPosition);
  row("", "", "Date", data.fDate);

  const drawImageBox = (label: string, img: PDFImage, maxW: number, maxH: number, x: number, top: number) => {
    const scale = Math.min(maxW / img.width, maxH / img.height, 1);
    const w = img.width * scale;
    const h = img.height * scale;
    textAt(label, x, top - 8, bold, 7.8);
    page.drawRectangle({ x, y: top - 16 - maxH - 8, width: maxW + 8, height: maxH + 8, borderColor: border, borderWidth: 0.6, borderDashArray: [3, 2] });
    page.drawImage(img, { x: x + 4 + (maxW - w) / 2, y: top - 16 - maxH - 4 + (maxH - h) / 2, width: w, height: h });
  };

  const sigImg = input.signaturePng ? await doc.embedPng(input.signaturePng).catch(() => null) : null;
  let stampImg: PDFImage | null = null;
  if (input.stamp) {
    stampImg = await (input.stamp.type === "png" ? doc.embedPng(input.stamp.bytes) : doc.embedJpg(input.stamp.bytes)).catch(() => null);
  }
  if (sigImg || stampImg) {
    ensure(130);
    y -= 6;
    const top = y;
    if (sigImg) drawImageBox("Authorised signature", sigImg, 240, 80, M, top);
    if (stampImg) drawImageBox("Company stamp", stampImg, 110, 100, M + 280, top);
    y -= 130;
  }

  /* Footers */
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const footer = `${form.companyName} – Supplier VAT Compliance Questionnaire (FTA Decision No. 13 of 2026)  ·  ${input.submissionId}`;
    p.drawLine({ start: { x: M, y: M + 14 }, end: { x: A4.w - M, y: M + 14 }, thickness: 0.4, color: border });
    p.drawText(winAnsi(footer), { x: M, y: M, size: 7, font: regular, color: muted });
    const pn = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pn, { x: A4.w - M - regular.widthOfTextAtSize(pn, 7), y: M, size: 7, font: regular, color: muted });
  });

  return doc.save();
}
