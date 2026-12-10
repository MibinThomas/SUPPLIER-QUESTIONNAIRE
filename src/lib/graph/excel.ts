import "server-only";
import ExcelJS from "exceljs";
import type { FormConfig } from "../forms";
import { getEnv } from "../env";
import {
  DOCUMENT_HEADERS,
  DOCUMENTS_SHEET,
  DOCUMENTS_TABLE,
  SUPPLIER_HEADERS,
  SUPPLIERS_SHEET,
  SUPPLIERS_TABLE,
} from "../register";
import { graphJson, GraphError } from "./client";
import { ensureFolderPath, getDriveId, getItemByPath, uploadBytes, type DriveItem } from "./drive";

type Cell = string | number;

function columnLetter(n: number): string {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Build an empty workbook containing the two sheets with styled header rows. */
async function buildEmptyWorkbook(form: FormConfig): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Supplier Onboarding";
  wb.created = new Date();
  const argb = "FF" + form.theme.primary.replace("#", "").toUpperCase();
  for (const [name, headers] of [
    [SUPPLIERS_SHEET, SUPPLIER_HEADERS],
    [DOCUMENTS_SHEET, DOCUMENT_HEADERS],
  ] as const) {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1, xSplit: name === SUPPLIERS_SHEET ? 1 : 0 }] });
    ws.addRow([...headers]);
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
    header.alignment = { vertical: "middle", wrapText: true };
    header.height = 36;
    headers.forEach((h, i) => (ws.getColumn(i + 1).width = Math.min(Math.max(h.length * 0.9, 14), 40)));
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

function workbookPath(form: FormConfig): string {
  return `${getEnv().rootFolder}/${form.sharepointFolder}/${form.registerFileName}`;
}

const workbookCache = new Map<string, string>();

/** Returns the drive item id of the company's register workbook, creating it (and its tables) if needed. */
export async function ensureRegister(form: FormConfig): Promise<string> {
  const cached = workbookCache.get(form.id);
  if (cached) return cached;

  const path = workbookPath(form);
  let item: DriveItem | null = await getItemByPath(path);
  if (!item) {
    const folder = await ensureFolderPath(`${getEnv().rootFolder}/${form.sharepointFolder}`);
    try {
      item = await uploadBytes(
        folder.id,
        form.registerFileName,
        await buildEmptyWorkbook(form),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "fail",
      );
    } catch (e) {
      if (!(e instanceof GraphError && e.status === 409)) throw e;
      item = await getItemByPath(path); // created concurrently
    }
    if (!item) throw new Error("Could not create register workbook");
  }

  await ensureTable(item.id, SUPPLIERS_SHEET, SUPPLIERS_TABLE, SUPPLIER_HEADERS);
  await ensureTable(item.id, DOCUMENTS_SHEET, DOCUMENTS_TABLE, DOCUMENT_HEADERS);
  workbookCache.set(form.id, item.id);
  return item.id;
}

async function ensureTable(itemId: string, sheet: string, table: string, headers: string[]) {
  const d = await getDriveId();
  const wb = `/drives/${d}/items/${itemId}/workbook`;
  const existing = await graphJson<{ id: string }>(`${wb}/tables/${encodeURIComponent(table)}`, { allow: [404] });
  if (existing) return;

  const ws = await graphJson<{ id: string }>(`${wb}/worksheets/${encodeURIComponent(sheet)}`, { allow: [404] });
  if (!ws) await graphJson(`${wb}/worksheets/add`, { method: "POST", json: { name: sheet }, retryConflict: true });

  const address = `A1:${columnLetter(headers.length)}1`;
  const sheetPath = `${wb}/worksheets/${encodeURIComponent(sheet)}`;
  await graphJson(`${sheetPath}/range(address='${address}')`, { method: "PATCH", json: { values: [headers] }, retryConflict: true });
  const created = await graphJson<{ id: string }>(`${sheetPath}/tables/add`, {
    method: "POST",
    json: { address, hasHeaders: true },
    retryConflict: true,
  });
  await graphJson(`${wb}/tables/${encodeURIComponent(created!.id)}`, {
    method: "PATCH",
    json: { name: table, style: "TableStyleMedium2", showBandedRows: true },
    retryConflict: true,
  });
}

export async function appendRows(form: FormConfig, table: string, rows: Cell[][]) {
  if (!rows.length) return;
  const d = await getDriveId();
  for (let attempt = 1; ; attempt++) {
    const itemId = await ensureRegister(form);
    try {
      await graphJson(`/drives/${d}/items/${itemId}/workbook/tables/${encodeURIComponent(table)}/rows/add`, {
        method: "POST",
        json: { index: null, values: rows },
        retryConflict: true,
      });
      return;
    } catch (e) {
      // Workbook moved/deleted/recreated since it was cached: resolve again once.
      if (attempt === 1 && e instanceof GraphError && e.status === 404) {
        workbookCache.delete(form.id);
        continue;
      }
      throw e;
    }
  }
}
