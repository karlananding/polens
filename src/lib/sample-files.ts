/**
 * Downloadable sample documents. Each one uses a deliberately different
 * vendor layout so the upload path proves format normalization:
 *
 *   Sample_PO_2026.csv          internal ERP export
 *     Line_No, Item_SKU, Product_Description, Order_Qty, Unit_Cost, Line_Total
 *   Sample_Vendor_Invoice.pdf   vendor-printed PDF invoice
 *     Description of Goods | Catalog # | Billed Units | Rate ($) | Extended Amount
 *   Sample_Alt_Invoice.xlsx     packing slip / alt invoice, header on row 5
 *     Amount | Qty_Shipped | Item_Name | Part_Code | Price_Each
 *
 * Every company, address and document number here is fictional.
 */

import type { OutCell } from "./csv";
import { extendCents } from "./reconcile";
import type { DocumentData } from "./types";

/** Embedded in the PDF's Keywords so the offline fallback can recognize it. */
export const SAMPLE_PDF_TAG = "po-lens-sample";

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

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function usd(cents: number) {
  return (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

// ---------------------------------------------------------------------------
// Vendor invoice: real text-based PDF (jsPDF)
// ---------------------------------------------------------------------------
export async function buildInvoicePdf(inv: DocumentData, poNumber: string, scenarioId: string): Promise<ArrayBuffer> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  pdf.setProperties({
    title: `Invoice ${inv.documentNumber}`,
    subject: `${inv.vendor} invoice for ${poNumber}`,
    author: inv.vendor,
    creator: "PO Lens sample generator",
    keywords: `${SAMPLE_PDF_TAG}:${scenarioId}:INVOICE`,
  });

  const W = 612;
  const L = 48;
  const R = W - 48;
  const ink: [number, number, number] = [15, 23, 42];
  const muted: [number, number, number] = [100, 116, 139];
  const brand: [number, number, number] = [30, 64, 175];

  // Vendor block
  pdf.setFillColor(...brand);
  pdf.rect(L, 46, 30, 30, "F");
  pdf.setTextColor(255, 255, 255).setFont("helvetica", "bold").setFontSize(15).text("A", L + 15, 66, { align: "center" });
  pdf.setTextColor(...ink).setFontSize(16).text(inv.vendor, L + 40, 58);
  pdf.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...muted);
  SAMPLE_PARTIES.vendorAddress.forEach((line, i) => pdf.text(line, L + 40, 71 + i * 11));

  // Invoice meta
  pdf.setTextColor(...brand).setFont("helvetica", "bold").setFontSize(24).text("INVOICE", R, 62, { align: "right" });
  const meta: [string, string][] = [
    ["Invoice #", inv.documentNumber],
    ["Invoice Date", inv.date],
    ["Customer PO", poNumber],
    ["Payment Terms", SAMPLE_PARTIES.terms],
    ["Due Date", addDays(inv.date, 30)],
  ];
  pdf.setFontSize(8.5);
  meta.forEach(([k, v], i) => {
    const y = 80 + i * 12;
    pdf.setFont("helvetica", "normal").setTextColor(...muted).text(k, R - 92, y, { align: "right" });
    pdf.setFont("helvetica", "bold").setTextColor(...ink).text(v, R, y, { align: "right" });
  });

  // Bill to / Ship to
  const blockY = 160;
  pdf.setDrawColor(226, 232, 240).setLineWidth(0.75).line(L, blockY - 14, R, blockY - 14);
  (
    [
      ["BILL TO", SAMPLE_PARTIES.billTo, L],
      ["SHIP TO", SAMPLE_PARTIES.shipTo, L + 230],
    ] as const
  ).forEach(([label, lines, x]) => {
    pdf.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...muted).text(label, x, blockY);
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...ink);
    lines.forEach((line, i) => pdf.text(line, x, blockY + 14 + i * 12));
  });
  pdf.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...muted).text("SHIP VIA", L + 420, blockY);
  pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...ink).text("Apex Fleet Delivery", L + 420, blockY + 14);

  // Line table: Description of Goods | Catalog # | Billed Units | Rate ($) | Extended Amount
  const cols = { desc: L + 8, cat: L + 228, units: L + 352, rate: L + 422, ext: R - 8 };
  let y = 240;
  pdf.setFillColor(241, 245, 249).rect(L, y - 13, R - L, 20, "F");
  pdf.setFont("helvetica", "bold").setFontSize(8).setTextColor(51, 65, 85);
  pdf.text("Description of Goods", cols.desc, y);
  pdf.text("Catalog #", cols.cat, y);
  pdf.text("Billed Units", cols.units, y, { align: "right" });
  pdf.text("Rate ($)", cols.rate, y, { align: "right" });
  pdf.text("Extended Amount", cols.ext, y, { align: "right" });
  y += 22;

  const lines = [
    ...inv.lineItems.map((l) => ({ desc: l.description, cat: l.sku, units: String(l.qty), rate: usd(Math.round(l.unitPrice * 100)), ext: extendCents(l.qty, l.unitPrice) })),
    // Ancillary charges print as the last lines of the table, as vendors usually do.
    ...inv.fees.map((f) => ({ desc: f.label, cat: f.type === "FUEL_SURCHARGE" ? "FUEL-SUR" : "FRT", units: "1", rate: usd(Math.round(f.amount * 100)), ext: Math.round(f.amount * 100) })),
  ];
  pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(...ink);
  lines.forEach((row, i) => {
    if (i % 2 === 1) pdf.setFillColor(248, 250, 252).rect(L, y - 12, R - L, 19, "F");
    pdf.text(row.desc, cols.desc, y);
    pdf.text(row.cat, cols.cat, y);
    pdf.text(row.units, cols.units, y, { align: "right" });
    pdf.text(row.rate, cols.rate, y, { align: "right" });
    pdf.text(usd(row.ext), cols.ext, y, { align: "right" });
    y += 19;
  });
  pdf.setDrawColor(203, 213, 225).line(L, y - 8, R, y - 8);

  // Totals
  const merch = merchCents(inv);
  const fees = feeCents(inv);
  const tax = Math.round(inv.tax * 100);
  y += 12;
  const totals: [string, string, boolean][] = [
    ["Subtotal", usd(merch + fees), false],
    [`${taxLabel(inv)} on taxable goods ($${usd(merch)})`, usd(tax), false],
    ["Grand Total (USD)", `$${usd(merch + fees + tax)}`, true],
  ];
  totals.forEach(([k, v, strong]) => {
    if (strong) {
      pdf.setFillColor(...brand).rect(R - 250, y - 13, 250, 21, "F");
      pdf.setTextColor(255, 255, 255).setFont("helvetica", "bold").setFontSize(10);
    } else {
      pdf.setTextColor(...ink).setFont("helvetica", "normal").setFontSize(9);
    }
    pdf.text(k, R - 242, y);
    pdf.text(v, R - 8, y, { align: "right" });
    y += 20;
  });

  // Footer
  pdf.setTextColor(...muted).setFont("helvetica", "normal").setFontSize(8);
  pdf.text(`Please reference ${inv.documentNumber} with your remittance. Payment due ${SAMPLE_PARTIES.terms} from invoice date.`, L, 700);
  pdf.text("Remit to: Apex Industrial Supply Co., Lockbox 7741, Columbus, OH 43260. Thank you for your business!", L, 712);
  pdf.setFontSize(7).text("Fictional sample document generated for the PO Lens portfolio demo (polens.gunukim.com). Not a real invoice.", L, 742);

  return pdf.output("arraybuffer");
}

/** Recognize a PO Lens sample PDF by its embedded Keywords tag. */
export function readSampleTag(bytes: Uint8Array): { scenarioId: string; kind: "PO" | "INVOICE" } | null {
  // The Info dictionary is plain text in jsPDF output; scan only the file.
  const text = new TextDecoder("latin1").decode(bytes);
  const m = text.match(new RegExp(`${SAMPLE_PDF_TAG}:([A-Z]):(PO|INVOICE)`));
  return m ? { scenarioId: m[1], kind: m[2] as "PO" | "INVOICE" } : null;
}
