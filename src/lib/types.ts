/**
 * Domain model for PO Lens.
 *
 * Every monetary value that leaves the reconciliation engine is an integer
 * number of cents. Unit prices on documents may carry fractional cents
 * (e.g. $0.035 per label), so they stay as plain dollars on `LineItem` and are
 * only converted to cents after being multiplied out.
 */

export type DocumentKind = "PO" | "INVOICE";

/** "pdf-sample": AI unavailable, so a PO Lens sample PDF was recognized by its embedded tag. */
export type DocumentSource = "sample" | "csv" | "xlsx" | "pdf" | "pdf-sample" | "text";

export interface LineItem {
  id: string;
  sku: string;
  description: string;
  /** Ordered qty on a PO, billed qty on an invoice. */
  qty: number;
  /** Dollars, may include fractional cents. */
  unitPrice: number;
  /** Units received on the dock (PO only; enables a 3-way match). */
  receivedQty?: number;
  /** Line total as printed on the source document (dollars), if present. */
  statedTotal?: number;
}

export type FeeType = "FREIGHT" | "FUEL_SURCHARGE" | "HANDLING" | "OTHER";

export interface Fee {
  id: string;
  label: string;
  type: FeeType;
  /** Dollars. */
  amount: number;
  /** Charge code printed on the document (e.g. "FUEL-SUR"), if any. */
  code?: string;
}

export interface DocumentData {
  kind: DocumentKind;
  documentNumber: string;
  vendor: string;
  date: string;
  lineItems: LineItem[];
  /** Freight, fuel surcharges, handling and other ancillary charges. */
  fees: Fee[];
  /** Sales tax in dollars as stated on the document. */
  tax: number;
  /** Sales tax rate in percent (8.25 = 8.25%) when the document states one. */
  taxRate?: number;
  source: DocumentSource;
  fileName?: string;
  /** Parser / extraction notes surfaced to the reviewer. */
  warnings?: string[];
}

export type DiscrepancyType = "PRICE_VARIANCE" | "QTY_OVERBILLED" | "QTY_SHORT" | "AMOUNT_MISMATCH" | "UNORDERED_FEE" | "TAX_MISMATCH";

/** Compact field codes shown in Findings and used to highlight table cells. */
export type FieldFlag = "QTY" | "PRICE" | "AMT" | "UNORDERED" | "MISSING";

export interface Discrepancy {
  type: DiscrepancyType;
  /** Overbilled exposure in cents (negative = vendor under-charged). */
  amountCents: number;
  detail: string;
  /** True when the amount is at or under the configured tolerance. */
  withinTolerance: boolean;
  /** Needs review but never blocks payment (e.g. billed fewer units than ordered). */
  informational?: boolean;
}

export type LineKind = "ITEM" | "FEE" | "TAX";

export type MatchType = "EXACT" | "FUZZY" | "UNMATCHED_INVOICE" | "UNMATCHED_PO" | "SUMMARY";

export type LineStatus =
  | "MATCHED" // agrees with the PO
  | "FLAGGED" // at least one discrepancy over tolerance
  | "WITHIN_TOLERANCE" // discrepancies exist but all fall inside tolerance
  | "SHORT_BILLED" // billed fewer units than ordered: review backorder / partial shipment
  | "UNDER_BILLED" // vendor billed less than the PO allows (favorable)
  | "NOT_BILLED"; // on the PO but missing from the invoice

export interface LineSide {
  sku: string;
  description: string;
  qty: number;
  unitPrice: number;
  totalCents: number;
  receivedQty?: number;
  /** Line amount printed on the document, when it was read from one. */
  statedTotalCents?: number;
}

export interface ReconciledLine {
  id: string;
  kind: LineKind;
  matchType: MatchType;
  /** 0..1 similarity for item matches. */
  matchScore: number;
  po?: LineSide;
  invoice?: LineSide;
  /** Invoice amount minus the amount the PO (and receiving) supports, in cents. */
  varianceCents: number;
  discrepancies: Discrepancy[];
  status: LineStatus;
  /** Mismatched fields, derived purely from the parsed numbers. */
  fields: FieldFlag[];
  /** Invoice − PO differences for the table (undefined when a side is missing). */
  diffs: { qty?: number; price?: number; amountCents?: number; qtyVsReceived?: number; varianceVsAmountCents?: number; statedVsComputedCents?: number };
}

export type ToleranceMode = "amount" | "percent";

export interface Tolerance {
  mode: ToleranceMode;
  /** Dollars when mode = "amount", percent when mode = "percent". */
  value: number;
}

export type ReconciliationStatus = "APPROVED_FOR_PAYMENT" | "HOLD_FOR_REVIEW";

export interface DiscrepancyResult {
  status: ReconciliationStatus;
  lines: ReconciledLine[];
  tolerance: Tolerance;
  totals: {
    poSubtotalCents: number;
    poTotalCents: number;
    invoiceSubtotalCents: number;
    invoiceTotalCents: number;
    /** What the PO + receiving + tax rate support paying. */
    supportedTotalCents: number;
    /** Sum of every line variance (invoice − supported), signed. */
    netVarianceCents: number;
    /** Sum of positive discrepancy amounts (overbilling exposure). */
    exposureCents: number;
    /** Exposure over tolerance: what blocks payment. */
    heldCents: number;
  };
  /** Lines with at least one discrepancy over tolerance. */
  flaggedLineCount: number;
  /** Lines with any discrepancy at all, including those within tolerance. */
  discrepancyLineCount: number;
  countsByType: Record<DiscrepancyType, number>;
  /** Expected sales tax rate (percent) used for the tax check, if known. */
  expectedTaxRate: number | null;
}
