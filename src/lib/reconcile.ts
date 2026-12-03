/**
 * Deterministic PO ↔ invoice reconciliation engine.
 *
 * All financial math lives here, in integer cents. The LLM is only ever used
 * upstream to *read* documents; it never computes a total, a variance or an
 * approval decision.
 *
 * For each invoice line the engine works out what the PO (and, when present,
 * the receiving record) supports paying, then explains any difference as one
 * or more typed discrepancies:
 *
 *   PRICE_VARIANCE  invoice unit price above the PO unit price
 *   QTY_OVERBILLED  billed qty above what was ordered or received
 *   UNORDERED_FEE   ghost line items, or freight / surcharges not on the PO
 *   TAX_MISMATCH    sales tax that doesn't match the PO's tax rate
 *
 * A configurable tolerance decides whether each discrepancy blocks payment.
 */

import { descriptionSimilarity, normalizeSku, pairItems } from "./match";
import type {
  Discrepancy,
  DiscrepancyResult,
  DiscrepancyType,
  DocumentData,
  Fee,
  LineItem,
  LineSide,
  ReconciledLine,
  Tolerance,
} from "./types";

export const DEFAULT_TOLERANCE: Tolerance = { mode: "amount", value: 0 };

/** Sales tax is allowed this much rounding slack before it is flagged. */
export const TAX_ROUNDING_SLACK_CENTS = 2;

/** Dollars → integer cents (handles 0.1 + 0.2 style float noise). */
export function toCents(dollars: number): number {
  return Math.round((dollars + Number.EPSILON) * 100);
}

/** qty × unit price, rounded once to the nearest cent. */
export function extendCents(qty: number, unitPrice: number): number {
  return Math.round(qty * unitPrice * 100 + Number.EPSILON * Math.sign(qty * unitPrice));
}

function side(item: LineItem): LineSide {
  return {
    sku: item.sku,
    description: item.description,
    qty: item.qty,
    unitPrice: item.unitPrice,
    totalCents: extendCents(item.qty, item.unitPrice),
    receivedQty: item.receivedQty,
    ...(item.statedTotal !== undefined ? { statedTotalCents: toCents(item.statedTotal) } : {}),
  };
}

function feeSide(fee: Fee): LineSide {
  return { sku: fee.code ?? "", description: fee.label, qty: 1, unitPrice: fee.amount, totalCents: toCents(fee.amount), receivedQty: undefined };
}

/** A printed line amount that disagrees with qty × unit price by more than a cent. */
function statedGap(s: LineSide | undefined): number {
  if (!s || s.statedTotalCents === undefined) return 0;
  const gap = s.statedTotalCents - s.totalCents;
  return Math.abs(gap) > 1 ? gap : 0;
}

/**
 * Field codes for the Findings chips and the red table cells. Pure function of
 * the parsed numbers, the line's discrepancies and the tolerance.
 */
export function deriveFields(line: Omit<ReconciledLine, "status" | "fields" | "diffs">, tolerance: Tolerance, poTotalCents: number) {
  const { po, invoice: inv } = line;
  const fields: ReconciledLine["fields"] = [];
  const diffs: ReconciledLine["diffs"] = {};
  if (line.matchType === "UNMATCHED_INVOICE") fields.push("UNORDERED");
  if (line.matchType === "UNMATCHED_PO") fields.push("MISSING");

  if (po && inv) {
    diffs.amountCents = inv.totalCents - po.totalCents;
    if (line.kind === "ITEM") {
      diffs.qty = round6(inv.qty - po.qty);
      diffs.price = round6(inv.unitPrice - po.unitPrice);
      const overReceived = po.receivedQty !== undefined && inv.qty > po.receivedQty + 1e-9;
      if (overReceived) diffs.qtyVsReceived = round6(inv.qty - po.receivedQty!);
      if (Math.abs(diffs.qty) > 1e-9 || overReceived) fields.push("QTY");
      if (Math.abs(diffs.price) > 0.001) fields.push("PRICE");
    }
  } else if (inv) {
    diffs.amountCents = inv.totalCents;
  }
  if (line.varianceCents > 0 && line.varianceCents !== diffs.amountCents) diffs.varianceVsAmountCents = line.varianceCents;
  const gap = statedGap(inv);
  if (gap) diffs.statedVsComputedCents = gap;

  if (line.kind === "TAX") {
    // Tax has its own rate check; a derived difference that follows other lines isn't AMT.
    if (line.discrepancies.some((d) => d.type === "TAX_MISMATCH")) fields.push("AMT");
  } else if (inv) {
    const base = po ? po.totalCents : poTotalCents;
    const amountOff = !isWithinTolerance(diffs.amountCents ?? 0, tolerance, base);
    const varianceOff = line.varianceCents > 0 && !isWithinTolerance(line.varianceCents, tolerance, base);
    if (amountOff || varianceOff || gap) fields.push("AMT");
  }
  return { fields, diffs };
}

function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

/** Is a discrepancy small enough to pass under the configured tolerance? */
export function isWithinTolerance(amountCents: number, tolerance: Tolerance, baseCents: number): boolean {
  const exposure = Math.abs(amountCents);
  if (exposure === 0) return true;
  if (tolerance.mode === "amount") return exposure <= toCents(Math.max(0, tolerance.value));
  if (baseCents <= 0) return false;
  return exposure * 100 <= baseCents * Math.max(0, tolerance.value) + 1e-9;
}

function money(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function unit(dollars: number): string {
  const digits = Math.round(dollars * 100) === dollars * 100 ? 2 : 4;
  return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
}

function fmtQty(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

/** Qty equal, unit price within $0.001, and extended amount equal to the cent. */
export function sidesAgree(po: LineSide, inv: LineSide): boolean {
  return Math.abs(po.qty - inv.qty) < 1e-9 && Math.abs(po.unitPrice - inv.unitPrice) <= 0.001 && po.totalCents === inv.totalCents;
}

function sumCents(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** Tax rate (percent) the PO implies: stated rate first, else tax ÷ merchandise. */
export function expectedTaxRate(po: DocumentData): number | null {
  if (typeof po.taxRate === "number" && Number.isFinite(po.taxRate) && po.taxRate >= 0) return po.taxRate;
  const merch = sumCents(po.lineItems.map((i) => extendCents(i.qty, i.unitPrice)));
  const tax = toCents(po.tax);
  if (merch > 0 && tax > 0) return (tax / merch) * 100;
  if (tax === 0) return 0;
  return null;
}

/** Fees match first on type, then on a reworded label ("Freight" ≈ "Freight & Delivery"). */
function feeSimilarity(po: Fee, inv: Fee): number {
  if (po.type === inv.type && po.type !== "OTHER") return 1;
  // An approved freight line never covers a fuel surcharge (or vice versa).
  if (po.type !== "OTHER" && inv.type !== "OTHER") return 0;
  return descriptionSimilarity(po.label, inv.label);
}

export function reconcile(po: DocumentData, invoice: DocumentData, tolerance: Tolerance = DEFAULT_TOLERANCE): DiscrepancyResult {
  const lines: ReconciledLine[] = [];
  const poSubtotalCents = sumCents(po.lineItems.map((i) => extendCents(i.qty, i.unitPrice)));
  const poFeesCents = sumCents(po.fees.map((f) => toCents(f.amount)));
  const poTotalCents = poSubtotalCents + poFeesCents + toCents(po.tax);

  const finish = (line: Omit<ReconciledLine, "status" | "fields" | "diffs">, underBilled = false): ReconciledLine => {
    const { fields, diffs } = deriveFields(line, tolerance, poTotalCents);
    const blocking = line.discrepancies.filter((d) => !d.withinTolerance && !d.informational);
    let status: ReconciledLine["status"];
    if (line.matchType === "UNMATCHED_PO") status = "NOT_BILLED";
    else if (blocking.length) status = "FLAGGED";
    else if (line.discrepancies.some((d) => d.type === "QTY_SHORT")) status = "SHORT_BILLED";
    else if (line.discrepancies.length) status = "WITHIN_TOLERANCE";
    else if (underBilled) status = "UNDER_BILLED";
    else status = "MATCHED";
    // Strict gate: a MATCHED item or fee agrees with the PO on qty, unit price and amount.
    // (Sales tax has its own rate check; its variance follows the flagged lines.)
    if (status === "MATCHED" && line.kind !== "TAX" && line.po && line.invoice && !sidesAgree(line.po, line.invoice)) {
      status = line.invoice.totalCents > line.po.totalCents ? "FLAGGED" : "UNDER_BILLED";
    }
    // A line with any field code is never MATCHED (codes and status come from the same numbers).
    if (status === "MATCHED" && fields.length) status = "FLAGGED";
    return { ...line, status, fields, diffs };
  };

  const discrepancy = (type: DiscrepancyType, amountCents: number, detail: string, baseCents: number, informational = false): Discrepancy => ({
    type,
    amountCents,
    detail,
    // Informational findings never hold payment, so tolerance doesn't apply to them.
    withinTolerance: informational || isWithinTolerance(amountCents, tolerance, baseCents),
    ...(informational ? { informational } : {}),
  });

  // ---- Merchandise lines ------------------------------------------------
  const pairs = pairItems(po.lineItems, invoice.lineItems);
  const pairByInv = new Map(pairs.map((p) => [p.invIndex, p]));
  const matchedPo = new Set(pairs.map((p) => p.poIndex));
  let supportedMerchCents = 0;
  let billedMerchCents = 0;

  invoice.lineItems.forEach((invItem, invIndex) => {
    const inv = side(invItem);
    billedMerchCents += inv.totalCents;
    const pair = pairByInv.get(invIndex);

    if (!pair) {
      // Ghost line item: billed but never ordered.
      lines.push(
        finish({
          id: `item-${invItem.id}`,
          kind: "ITEM",
          matchType: "UNMATCHED_INVOICE",
          matchScore: 0,
          invoice: inv,
          varianceCents: inv.totalCents,
          discrepancies:
            inv.totalCents > 0
              ? [discrepancy("UNORDERED_FEE", inv.totalCents, `"${invItem.description || invItem.sku}" is not on the PO`, poTotalCents)]
              : [],
        }),
      );
      return;
    }

    const poItem = po.lineItems[pair.poIndex];
    const poSide = side(poItem);
    // Billable cap: what was ordered, further limited by what was received.
    const cap = Math.max(0, Math.min(poItem.qty, poItem.receivedQty ?? poItem.qty));
    const acceptedQty = Math.min(Math.max(invItem.qty, 0), cap);
    const supportedCents = extendCents(acceptedQty, Math.min(invItem.unitPrice, poItem.unitPrice));
    supportedMerchCents += supportedCents;
    const varianceCents = inv.totalCents - supportedCents;
    const lineBase = poSide.totalCents;

    const found: Discrepancy[] = [];
    const priceDelta = invItem.unitPrice - poItem.unitPrice;
    let priceCents = 0;
    if (priceDelta > 1e-9 && acceptedQty > 0) {
      priceCents = extendCents(acceptedQty, priceDelta);
      found.push(
        discrepancy(
          "PRICE_VARIANCE",
          priceCents,
          `Unit price ${unit(invItem.unitPrice)} vs PO ${unit(poItem.unitPrice)} (+${unit(priceDelta)} × ${acceptedQty})`,
          lineBase,
        ),
      );
    }
    const overQty = invItem.qty - cap;
    if (overQty > 1e-9) {
      // Remainder of the variance, so price + qty always sum to the line variance exactly.
      const qtyCents = varianceCents - priceCents;
      const received = poItem.receivedQty;
      const why =
        received !== undefined && received < poItem.qty
          ? `Billed ${invItem.qty}, received ${received} (ordered ${poItem.qty})`
          : `Billed ${invItem.qty}, ordered ${poItem.qty}`;
      found.push(discrepancy("QTY_OVERBILLED", qtyCents, `${why}: ${overQty} unit${overQty === 1 ? "" : "s"} over`, lineBase));
    }
    const printedGap = statedGap(inv);
    if (printedGap) {
      // The invoice's own arithmetic is off: its printed amount ≠ billed qty × unit price.
      found.push(
        discrepancy(
          "AMOUNT_MISMATCH",
          printedGap,
          `Printed amount ${money(inv.statedTotalCents!)} ≠ ${fmtQty(invItem.qty)} × ${unit(invItem.unitPrice)} = ${money(inv.totalCents)}`,
          lineBase,
        ),
      );
    }
    const shortQty = poItem.qty - invItem.qty;
    if (shortQty > 1e-9) {
      // Billed fewer units than ordered. Paying for what was billed is safe, so this
      // never holds the invoice, but the line is not a match: someone should confirm
      // a backorder / partial shipment and keep the balance open on the PO.
      const received = poItem.receivedQty;
      const open = `${fmtQty(shortQty)} unit${shortQty === 1 ? "" : "s"} (${money(extendCents(shortQty, poItem.unitPrice))}) still open on the PO`;
      const why =
        received === undefined
          ? `Billed ${fmtQty(invItem.qty)} of ${fmtQty(poItem.qty)} ordered: ${open}. Confirm backorder or partial shipment`
          : invItem.qty < received
            ? `Billed ${fmtQty(invItem.qty)}, received ${fmtQty(received)} of ${fmtQty(poItem.qty)} ordered: ${fmtQty(received - invItem.qty)} received unit(s) not yet billed`
            : `Billed ${fmtQty(invItem.qty)} = received ${fmtQty(received)} of ${fmtQty(poItem.qty)} ordered: ${open}`;
      found.push(discrepancy("QTY_SHORT", -extendCents(shortQty, poItem.unitPrice), why, lineBase, true));
    }

    lines.push(
      finish({
        id: `item-${invItem.id}`,
        kind: "ITEM",
        matchType: normalizeSku(poItem.sku) && poItem.sku.trim().toUpperCase() === invItem.sku.trim().toUpperCase() ? "EXACT" : "FUZZY",
        matchScore: pair.score,
        po: poSide,
        invoice: inv,
        varianceCents,
        discrepancies: found,
      }, priceDelta < -1e-9),
    );
  });

  po.lineItems.forEach((poItem, poIndex) => {
    if (matchedPo.has(poIndex)) return;
    lines.push(
      finish({
        id: `po-${poItem.id}`,
        kind: "ITEM",
        matchType: "UNMATCHED_PO",
        matchScore: 0,
        po: side(poItem),
        varianceCents: 0,
        discrepancies: [],
      }),
    );
  });

  // ---- Ancillary fees ---------------------------------------------------
  const feePairs = pairItems(
    po.fees.map((f) => ({ ...f, sku: "", description: f.label })),
    invoice.fees.map((f) => ({ ...f, sku: "", description: f.label })),
    feeSimilarity,
    0.5,
  );
  const feePairByInv = new Map(feePairs.map((p) => [p.invIndex, p]));
  const matchedPoFees = new Set(feePairs.map((p) => p.poIndex));
  let supportedFeesCents = 0;

  invoice.fees.forEach((fee, invIndex) => {
    const inv = feeSide(fee);
    const pair = feePairByInv.get(invIndex);
    if (!pair) {
      lines.push(
        finish({
          id: `fee-${fee.id}`,
          kind: "FEE",
          matchType: "UNMATCHED_INVOICE",
          matchScore: 0,
          invoice: inv,
          varianceCents: inv.totalCents,
          discrepancies:
            inv.totalCents > 0 ? [discrepancy("UNORDERED_FEE", inv.totalCents, `${fee.label} was not approved on the PO`, poTotalCents)] : [],
        }),
      );
      return;
    }
    const poFee = po.fees[pair.poIndex];
    const poSide = feeSide(poFee);
    const supported = Math.min(inv.totalCents, poSide.totalCents);
    supportedFeesCents += supported;
    const over = inv.totalCents - supported;
    lines.push(
      finish({
        id: `fee-${fee.id}`,
        kind: "FEE",
        matchType: "FUZZY",
        matchScore: pair.score,
        po: poSide,
        invoice: inv,
        varianceCents: inv.totalCents - supported,
        discrepancies:
          over > 0 ? [discrepancy("UNORDERED_FEE", over, `${fee.label} ${money(inv.totalCents)} exceeds approved ${money(poSide.totalCents)}`, poSide.totalCents)] : [],
      }),
    );
  });

  po.fees.forEach((fee, poIndex) => {
    if (matchedPoFees.has(poIndex)) return;
    lines.push(
      finish({ id: `pofee-${fee.id}`, kind: "FEE", matchType: "UNMATCHED_PO", matchScore: 0, po: feeSide(fee), varianceCents: 0, discrepancies: [] }),
    );
  });

  // ---- Sales tax --------------------------------------------------------
  const rate = expectedTaxRate(po);
  const invTaxCents = toCents(invoice.tax);
  const poTaxCents = toCents(po.tax);
  let supportedTaxCents = invTaxCents;
  if (invTaxCents > 0 || poTaxCents > 0) {
    const found: Discrepancy[] = [];
    if (rate === null) {
      supportedTaxCents = 0;
      found.push(discrepancy("TAX_MISMATCH", invTaxCents, "Invoice charges sales tax but the PO has no tax terms", poTotalCents));
    } else {
      // Arithmetic check: tax the vendor should have charged on what they billed.
      const expectedOnBilled = Math.round((billedMerchCents * rate) / 100);
      const diff = invTaxCents - expectedOnBilled;
      // Payable tax: the PO rate applied to merchandise the PO supports.
      supportedTaxCents = Math.min(invTaxCents, Math.round((supportedMerchCents * rate) / 100));
      if (Math.abs(diff) > TAX_ROUNDING_SLACK_CENTS) {
        const billedRate = billedMerchCents > 0 ? (invTaxCents / billedMerchCents) * 100 : 0;
        found.push(
          discrepancy(
            "TAX_MISMATCH",
            diff,
            `Tax ${money(invTaxCents)} (${billedRate.toFixed(2)}%) vs expected ${money(expectedOnBilled)} at PO rate ${rate.toFixed(2)}%`,
            poTaxCents || poTotalCents,
          ),
        );
      }
    }
    lines.push(
      finish({
        id: "tax",
        kind: "TAX",
        matchType: "SUMMARY",
        matchScore: 1,
        po: { sku: "", description: rate !== null ? `Sales tax (${rate.toFixed(2)}%)` : "Sales tax", qty: 1, unitPrice: po.tax, totalCents: poTaxCents },
        invoice: { sku: "", description: "Sales tax", qty: 1, unitPrice: invoice.tax, totalCents: invTaxCents },
        varianceCents: invTaxCents - supportedTaxCents,
        discrepancies: found,
      }),
    );
  }

  // ---- Roll-up ----------------------------------------------------------
  const invoiceFeesCents = sumCents(invoice.fees.map((f) => toCents(f.amount)));
  const invoiceTotalCents = billedMerchCents + invoiceFeesCents + invTaxCents;
  const supportedTotalCents = supportedMerchCents + supportedFeesCents + supportedTaxCents;
  const all = lines.flatMap((l) => l.discrepancies);
  const countsByType: Record<DiscrepancyType, number> = { PRICE_VARIANCE: 0, QTY_OVERBILLED: 0, QTY_SHORT: 0, AMOUNT_MISMATCH: 0, UNORDERED_FEE: 0, TAX_MISMATCH: 0 };
  for (const d of all) countsByType[d.type]++;

  const flaggedLineCount = lines.filter((l) => l.status === "FLAGGED").length;
  return {
    status: flaggedLineCount > 0 ? "HOLD_FOR_REVIEW" : "APPROVED_FOR_PAYMENT",
    lines,
    tolerance,
    totals: {
      poSubtotalCents,
      poTotalCents,
      invoiceSubtotalCents: billedMerchCents,
      invoiceTotalCents,
      supportedTotalCents,
      netVarianceCents: invoiceTotalCents - supportedTotalCents,
      exposureCents: sumCents(all.map((d) => Math.max(0, d.amountCents))),
      heldCents: sumCents(all.filter((d) => !d.withinTolerance).map((d) => Math.abs(d.amountCents))),
    },
    flaggedLineCount,
    discrepancyLineCount: lines.filter((l) => l.discrepancies.length > 0).length,
    countsByType,
    expectedTaxRate: rate,
  };
}

export const DISCREPANCY_LABELS: Record<DiscrepancyType, string> = {
  PRICE_VARIANCE: "Price variance",
  QTY_OVERBILLED: "Qty over-billed",
  QTY_SHORT: "Qty short-billed",
  AMOUNT_MISMATCH: "Amount math error",
  UNORDERED_FEE: "Unordered fee",
  TAX_MISMATCH: "Tax mismatch",
};

export { money as formatCents };
