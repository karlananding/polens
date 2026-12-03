/**
 * Workflow outputs built from a reconciliation result: sample source files,
 * the accounting export, and the vendor dispute email. Pure functions only.
 */

import type { OutCell } from "./csv";
import { DISCREPANCY_LABELS, extendCents, formatCents } from "./reconcile";
import type { DiscrepancyResult, DocumentData, LineStatus, ReconciledLine } from "./types";

const dollars = (cents: number) => (cents / 100).toFixed(2);

// ---------------------------------------------------------------------------
// Sample source documents (what a buyer's ERP / vendor portal would export)
// ---------------------------------------------------------------------------
export function documentToRows(doc: DocumentData): OutCell[][] {
  const isPo = doc.kind === "PO";
  const rows: OutCell[][] = [
    [isPo ? "Purchase Order" : "Invoice #", doc.documentNumber],
    ["Vendor", doc.vendor],
    [isPo ? "PO Date" : "Invoice Date", doc.date],
    ["Note", "Fictional sample data for the PO Lens portfolio demo"],
    [],
    isPo
      ? ["SKU", "Description", "Qty Ordered", "Qty Received", "Unit Price", "Line Total"]
      : ["Item #", "Description", "Qty Billed", "Unit Price", "Extended Price"],
  ];
  let merch = 0;
  for (const l of doc.lineItems) {
    const total = extendCents(l.qty, l.unitPrice);
    merch += total;
    rows.push(
      isPo
        ? [l.sku, l.description, l.qty, l.receivedQty ?? "", l.unitPrice.toFixed(2), dollars(total)]
        : [l.sku, l.description, l.qty, l.unitPrice.toFixed(2), dollars(total)],
    );
  }
  const pad = isPo ? ["", "", "", ""] : ["", "", ""];
  const fees = doc.fees.reduce((s, f) => s + Math.round(f.amount * 100), 0);
  const tax = Math.round(doc.tax * 100);
  rows.push(["", "Subtotal", ...pad.slice(1), dollars(merch)]);
  for (const f of doc.fees) rows.push(["", f.label, ...pad.slice(1), f.amount.toFixed(2)]);
  rows.push(["", doc.taxRate !== undefined ? `Sales Tax (${doc.taxRate}%)` : "Sales Tax", ...pad.slice(1), dollars(tax)]);
  rows.push(["", "Total", ...pad.slice(1), dollars(merch + fees + tax)]);
  return rows;
}

// ---------------------------------------------------------------------------
// Accounting export
// ---------------------------------------------------------------------------
export const STATUS_LABELS: Record<LineStatus, string> = {
  MATCHED: "Matched",
  FLAGGED: "Flagged",
  WITHIN_TOLERANCE: "Within tolerance",
  UNDER_BILLED: "Under PO price",
  NOT_BILLED: "Not billed",
};

export function lineLabel(l: ReconciledLine): string {
  return l.invoice?.description || l.po?.description || "";
}

export function resultToRows(result: DiscrepancyResult, po: DocumentData, invoice: DocumentData): OutCell[][] {
  const header = [
    "PO Number",
    "Invoice Number",
    "Vendor",
    "Line Type",
    "PO SKU",
    "Invoice SKU",
    "Description",
    "PO Qty",
    "Received Qty",
    "Invoice Qty",
    "PO Unit Price",
    "Invoice Unit Price",
    "PO Amount",
    "Invoice Amount",
    "Variance",
    "Discrepancy Types",
    "Line Status",
    "Notes",
  ];
  const rows: OutCell[][] = [header];
  for (const l of result.lines) {
    rows.push([
      po.documentNumber,
      invoice.documentNumber,
      invoice.vendor || po.vendor,
      l.kind,
      l.po?.sku ?? "",
      l.invoice?.sku ?? "",
      lineLabel(l),
      l.kind === "ITEM" ? (l.po?.qty ?? "") : "",
      l.kind === "ITEM" ? (l.po?.receivedQty ?? "") : "",
      l.kind === "ITEM" ? (l.invoice?.qty ?? "") : "",
      l.kind === "ITEM" && l.po ? l.po.unitPrice : "",
      l.kind === "ITEM" && l.invoice ? l.invoice.unitPrice : "",
      l.po ? dollars(l.po.totalCents) : "",
      l.invoice ? dollars(l.invoice.totalCents) : "",
      dollars(l.varianceCents),
      l.discrepancies.map((d) => d.type).join("; "),
      STATUS_LABELS[l.status],
      l.discrepancies.map((d) => d.detail + (d.withinTolerance ? " (within tolerance)" : "")).join("; "),
    ]);
  }
  const t = result.totals;
  rows.push([]);
  rows.push(["Summary", "", "", "", "", "", "PO total", "", "", "", "", "", dollars(t.poTotalCents)]);
  rows.push(["", "", "", "", "", "", "Invoice total", "", "", "", "", "", "", dollars(t.invoiceTotalCents)]);
  rows.push(["", "", "", "", "", "", "Supported by PO + receiving", "", "", "", "", "", "", dollars(t.supportedTotalCents)]);
  rows.push(["", "", "", "", "", "", "Net variance", "", "", "", "", "", "", "", dollars(t.netVarianceCents)]);
  rows.push(["", "", "", "", "", "", "Decision", "", "", "", "", "", "", "", "", "", result.status === "APPROVED_FOR_PAYMENT" ? "APPROVED FOR PAYMENT" : "HOLD FOR REVIEW"]);
  return rows;
}

// ---------------------------------------------------------------------------
// Vendor dispute email
// ---------------------------------------------------------------------------
export interface EmailDraft {
  subject: string;
  body: string;
}

export function disputeEmail(result: DiscrepancyResult, po: DocumentData, invoice: DocumentData): EmailDraft | null {
  const flagged = result.lines.filter((l) => l.status === "FLAGGED");
  if (!flagged.length) return null;
  const vendor = invoice.vendor || po.vendor || "your team";
  const invNo = invoice.documentNumber || "(invoice number)";
  const poNo = po.documentNumber || "(PO number)";
  let disputed = flagged.reduce((s, l) => s + l.discrepancies.filter((d) => !d.withinTolerance).reduce((a, d) => a + Math.max(0, d.amountCents), 0), 0);

  const bullets: string[] = [];
  flagged.forEach((l) => {
    const ref = l.invoice?.sku || l.po?.sku;
    const name = `${ref ? `${ref} — ` : ""}${lineLabel(l)}`;
    for (const d of l.discrepancies.filter((x) => !x.withinTolerance)) {
      bullets.push(`  ${bullets.length + 1}. ${name}\n     ${DISCREPANCY_LABELS[d.type]}: ${d.detail}. Difference: ${formatCents(d.amountCents)}`);
    }
  });

  // Sales tax the vendor charged on disputed merchandise is disputed with it.
  const invoiceTaxed = result.lines.some((l) => l.kind === "TAX" && (l.invoice?.totalCents ?? 0) > 0);
  const disputedMerch = flagged
    .filter((l) => l.kind === "ITEM")
    .flatMap((l) => l.discrepancies)
    .filter((d) => !d.withinTolerance && d.amountCents > 0)
    .reduce((s, d) => s + d.amountCents, 0);
  const taxOnDisputed = invoiceTaxed && result.expectedTaxRate ? Math.round((disputedMerch * result.expectedTaxRate) / 100) : 0;
  if (taxOnDisputed > 0) {
    bullets.push(`  ${bullets.length + 1}. Sales tax on the items above at ${result.expectedTaxRate!.toFixed(2)}%. Difference: ${formatCents(taxOnDisputed)}`);
    disputed += taxOnDisputed;
  }
  const corrected = result.totals.invoiceTotalCents - disputed;
  const body = [
    `Hello ${vendor} Accounts Receivable team,`,
    "",
    `Thank you for invoice ${invNo}${invoice.date ? ` dated ${invoice.date}` : ""}. During our standard three-way match against purchase order ${poNo}${po.date ? ` (issued ${po.date})` : ""}, we found the following discrepancies:`,
    "",
    ...bullets,
    "",
    `Total disputed: ${formatCents(disputed)}`,
    `Invoice total as billed: ${formatCents(result.totals.invoiceTotalCents)}`,
    `Undisputed balance: ${formatCents(corrected)}`,
    "",
    "Could you please review these items and send a corrected invoice or a credit memo for the difference? If any of these charges were authorized separately (for example, a change order or an approved surcharge), please share that documentation and we'll update our records.",
    "",
    "The undisputed portion of the invoice is being processed under our normal payment terms; the disputed amount is on hold pending your response.",
    "",
    "Thank you for your help,",
    "",
    "[Your Name]",
    "Accounts Payable",
    "[Company Name] | [Phone] | [Email]",
  ].join("\n");

  return { subject: `Invoice ${invNo} — Discrepancies vs. PO ${poNo} (${formatCents(disputed)} disputed)`, body };
}
