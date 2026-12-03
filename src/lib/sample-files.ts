/**
 * Downloadable sample documents. Each one uses a deliberately different
 * vendor layout so the upload path proves format normalization:
 *
 *   Sample_PO_2026.csv          internal ERP export
 *     Line_No, Item_SKU, Product_Description, Order_Qty, Unit_Cost, Line_Total
 *   Sample_Vendor_Invoice.xlsx  vendor packing slip / invoice, header on row 5
 *     Amount | Qty_Shipped | Item_Name | Part_Code | Price_Each
 *
 * Every company, address and document number here is fictional.
 */

import type { OutCell } from "./csv";
import { extendCents } from "./reconcile";
import type { DocumentData } from "./types";

export const SAMPLE_PARTIES = {
  vendorAddress: ["4100 Foundry Row, Suite 200", "Columbus, OH 43219", "(614) 555-0142  |  ar@apex-industrial.example"],
  billTo: ["Northgate Fabrication LLC", "Attn: Accounts Payable", "88 Mill Street", "Dayton, OH 45402"],
  shipTo: ["Northgate Fabrication LLC", "Receiving - Dock B", "1250 Canal Industrial Pkwy", "Dayton, OH 45404"],
  terms: "Net 30",
  freightTerms: "FOB Destination - Prepaid & Included",
};

const money = (cents: number) => (cents / 100).toFixed(2);
const merchCents = (doc: DocumentData) => doc.lineItems.reduce((s, l) => s + extendCents(l.qty, l.unitPrice), 0);
const feeCents = (doc: DocumentData) => doc.fees.reduce((s, f) => s + Math.round(f.amount * 100), 0);
/** Stated rate, else the effective rate on merchandise (vendors print one). */
function taxLabel(doc: DocumentData) {
  const merch = merchCents(doc);
  const rate = doc.taxRate ?? (merch > 0 && doc.tax > 0 ? Math.round((doc.tax * 100 * 10000) / merch) / 100 : undefined);
  return rate !== undefined ? `Sales Tax (${rate}%)` : "Sales Tax";
}

// ---------------------------------------------------------------------------
// Purchase order: internal ERP CSV export
// ---------------------------------------------------------------------------
export function poErpRows(po: DocumentData): OutCell[][] {
  const hasReceipts = po.lineItems.some((l) => l.receivedQty !== undefined);
  const rows: OutCell[][] = [
    ["PO_Number", po.documentNumber],
    ["Vendor", po.vendor],
    ["PO_Date", po.date],
    ["Freight_Terms", po.fees.length ? "Billed per PO" : SAMPLE_PARTIES.freightTerms],
    ["Note", "Fictional sample data for the PO Lens portfolio demo"],
    [],
    // Receiving data (3-way match) only exists for some POs; it's appended, never reorders the core columns.
    ["Line_No", "Item_SKU", "Product_Description", "Order_Qty", "Unit_Cost", "Line_Total", ...(hasReceipts ? ["Received_Qty"] : [])],
  ];
  po.lineItems.forEach((l, i) =>
    rows.push([i + 1, l.sku, l.description, l.qty, l.unitPrice.toFixed(2), money(extendCents(l.qty, l.unitPrice)), ...(hasReceipts ? [l.receivedQty ?? ""] : [])]),
  );
  const merch = merchCents(po);
  const tax = Math.round(po.tax * 100);
  rows.push(["", "", "Merchandise Subtotal", "", "", money(merch)]);
  for (const f of po.fees) rows.push(["", "", f.label, "", "", f.amount.toFixed(2)]);
  rows.push(["", "", taxLabel(po), "", "", money(tax)]);
  rows.push(["", "", "PO Total", "", "", money(merch + feeCents(po) + tax)]);
  return rows;
}

// ---------------------------------------------------------------------------
// Alt invoice / packing slip: reordered columns, header on row 5
// ---------------------------------------------------------------------------
export function altInvoiceRows(inv: DocumentData, poNumber: string): OutCell[][] {
  const rows: OutCell[][] = [
    [inv.vendor],
    [`${SAMPLE_PARTIES.vendorAddress[0]}, ${SAMPLE_PARTIES.vendorAddress[1]}`],
    [`Packing Slip / Invoice #: ${inv.documentNumber} | PO: ${poNumber} | Invoice Date: ${inv.date}`],
    [],
    ["Amount", "Qty_Shipped", "Item_Name", "Part_Code", "Price_Each"],
  ];
  for (const l of inv.lineItems) rows.push([extendCents(l.qty, l.unitPrice) / 100, l.qty, l.description, l.sku, l.unitPrice]);
  for (const f of inv.fees) rows.push([f.amount, 1, f.label, f.type === "FUEL_SURCHARGE" ? "FUEL-SUR" : "FRT", f.amount]);
  const merch = merchCents(inv);
  const tax = Math.round(inv.tax * 100);
  rows.push([], [(merch + feeCents(inv)) / 100, "", "Subtotal"]);
  rows.push([tax / 100, "", `${taxLabel(inv)} on taxable goods`]);
  rows.push([(merch + feeCents(inv) + tax) / 100, "", "Grand Total"]);
  return rows;
}

export async function buildAltInvoiceXlsx(inv: DocumentData, poNumber: string): Promise<Blob> {
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.aoa_to_sheet(altInvoiceRows(inv, poNumber));
  ws["!cols"] = [{ wch: 11 }, { wch: 12 }, { wch: 36 }, { wch: 14 }, { wch: 11 }];

  // Live formulas (with cached values) so editing a Qty_Shipped or Price_Each in
  // Excel / Sheets recalculates Amount, Subtotal, Sales Tax and Grand Total.
  const first = 6; // header is on row 5
  const lastItem = first + inv.lineItems.length - 1;
  const lastLine = lastItem + inv.fees.length;
  const subtotalRow = lastLine + 2; // one blank row
  const merch = merchCents(inv);
  const rate = merch > 0 ? Math.round((inv.tax * 100 * 10000) / merch) / 10000 : 0; // e.g. 0.0825
  const setFormula = (addr: string, f: string) => {
    const cell = ws[addr] as { f?: string } | undefined;
    if (cell) cell.f = f;
  };
  for (let r = first; r <= lastLine; r++) setFormula(`A${r}`, `B${r}*E${r}`);
  setFormula(`A${subtotalRow}`, `SUM(A${first}:A${lastLine})`);
  setFormula(`A${subtotalRow + 1}`, `ROUND(SUM(A${first}:A${lastItem})*${rate},2)`);
  setFormula(`A${subtotalRow + 2}`, `A${subtotalRow}+A${subtotalRow + 1}`);
  for (const [addr, cell] of Object.entries(ws)) {
    if (addr.startsWith("!")) continue;
    const c = cell as { t?: string; z?: string };
    // Currency format on the Amount and Price_Each columns (not Qty).
    if (c.t === "n" && /^[AE]\d+$/.test(addr)) c.z = "$#,##0.00";
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Packing Slip");
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
