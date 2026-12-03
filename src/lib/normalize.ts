/**
 * Turns messy spreadsheet rows (CSV/XLSX) or AI-extracted JSON into a clean
 * `DocumentData`. Shared by the browser parsers and the PDF API route so both
 * paths obey identical rules.
 */

import type { DocumentData, DocumentKind, DocumentSource, Fee, FeeType, LineItem } from "./types";

export type Cell = string | number | boolean | null | undefined | Date;

type Field = "sku" | "description" | "qty" | "received" | "unitPrice" | "total" | "type";

/** Header aliases after normalization (lower-case, alphanumerics + spaces). */
const ALIASES: Record<Field, string[]> = {
  received: ["qty received", "received", "received qty", "recd", "recd qty", "qty recd", "rcvd", "qty rcvd", "receipt qty", "quantity received"],
  total: ["total", "line total", "amount", "extended", "ext price", "extended price", "ext amount", "extended amount", "line amount", "net amount", "total price", "ext", "line value"],
  unitPrice: ["unit price", "price", "unit cost", "rate", "cost", "price each", "unit amount", "price ea", "unit rate", "net price"],
  qty: ["qty", "quantity", "qty ordered", "ordered", "order qty", "qty billed", "billed qty", "qty shipped", "shipped", "units", "qty invoiced", "invoiced qty", "billed units", "units billed", "units shipped", "quantity ordered", "quantity billed", "ord qty"],
  sku: ["sku", "item", "item no", "item number", "item code", "part", "part no", "part number", "product code", "catalog", "catalog no", "vendor item", "material", "item id", "product id", "code", "model"],
  description: ["description", "desc", "item description", "product", "product name", "details", "item name", "name", "product description", "line description"],
  type: ["type", "line type", "category", "charge type", "kind"],
};

export function normHeader(h: Cell): string {
  return String(h ?? "")
    .toLowerCase()
    .replace(/'/g, "")
    .replace(/#/g, " no ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function fieldFor(header: string): Field | null {
  if (!header || /\b(uom|measure)\b/.test(header)) return null;
  for (const field of Object.keys(ALIASES) as Field[]) {
    if (ALIASES[field].includes(header)) return field;
  }
  // Looser fallbacks for long vendor headers ("Qty Shipped This Invoice").
  if (/\brec(eiv|v|')?e?d\b|\breceived\b/.test(header)) return "received";
  if (/\b(ext|extended|line total|amount)\b/.test(header)) return "total";
  if (/\b(unit|price|cost)\b/.test(header)) return "unitPrice";
  if (/\b(qty|quantity)\b/.test(header)) return "qty";
  if (/\b(sku|part|item no|item code|catalog)\b/.test(header)) return "sku";
  if (/\bdesc/.test(header)) return "description";
  return null;
}

/** "$1,234.50", "(12.00)", "1.234,00"-free US formats → number | null. */
export function parseNumber(v: Cell): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined || typeof v === "boolean" || v instanceof Date) return null;
  let s = String(v).trim();
  if (!s) return null;
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[()$,\s]|USD/gi, "").replace(/^-|-$/g, "");
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

const SUMMARY_RE =
  /^((merchandise|product|goods|line|item|taxable)\s+)?(sub[\s-]?total|subtotal|grand total|total|invoice total|po total|order total|total due|amount due|balance( due)?|net total|merchandise total)\b/i;
/** Totals that are never a line item or a tax line, wherever they appear in the label. */
const STRONG_TOTAL_RE = /\b(sub[\s-]?total|invoice total|grand total|order total|po total|net total|total due|balance due|amount due|total\s+(incl|including|with|after)\b)/i;
/** Footer keywords: a SKU-less row containing any of these in any text cell is a summary row. */
const FOOTER_RE = /\b(sub[\s-]?total|total|balance due|amount due|summary)\b/i;
const TAX_RE = /\b(sales\s*tax|tax|vat|gst|hst|use tax)\b/i;
const FEE_RE = /\b(freight|shipping|delivery|fuel|surcharge|handling|s\s*&\s*h|restock|restocking|expedite|expedited|rush|pallet fee|liftgate|hazmat|service fee|processing fee|small order fee|fee)\b/i;

export function classifyFee(label: string): FeeType {
  if (/fuel|surcharge/i.test(label)) return "FUEL_SURCHARGE";
  if (/freight|shipping|delivery|ltl|liftgate/i.test(label)) return "FREIGHT";
  if (/handling|s\s*&\s*h/i.test(label)) return "HANDLING";
  return "OTHER";
}

function parseRate(text: string): number | undefined {
  const m = text.match(/(\d{1,2}(?:\.\d+)?)\s*%/);
  return m ? Number(m[1]) : undefined;
}

type MetaKey = "documentNumber" | "vendor" | "date";
const NUM_SUFFIX = String.raw`(\s(no|number|num|id))?$`;
/** Ordered by priority: a document's own number beats a cross-reference. */
const META: Record<DocumentKind, { key: MetaKey; re: RegExp; rank: number }[]> = {
  PO: [
    { key: "documentNumber", re: new RegExp(`^(po|p o|purchase order|order)${NUM_SUFFIX}`), rank: 0 },
    { key: "documentNumber", re: new RegExp(`^(document)${NUM_SUFFIX}`), rank: 1 },
    { key: "date", re: /^(po date|order date|date|issue date)$/, rank: 0 },
  ],
  INVOICE: [
    { key: "documentNumber", re: new RegExp(`^(.*\\s)?(invoice|inv|bill)${NUM_SUFFIX}`), rank: 0 },
    { key: "documentNumber", re: new RegExp(`^(document)${NUM_SUFFIX}`), rank: 1 },
    { key: "date", re: /^(invoice date|bill date|date|issue date)$/, rank: 0 },
    { key: "date", re: /^(ship date|shipped|delivery date)$/, rank: 1 },
  ],
};
const VENDOR_RE = /^(vendor|supplier|seller|sold by|remit to|from|vendor name|supplier name)$/;
const COMPANY_RE = /\b(co|company|inc|incorporated|llc|ltd|corp|corporation|supply|industries|group|distributors?)\b\.?/i;

/** "Key, Value" cells, or "Key: Value | Key: Value" packed into one cell. */
function metaPairs(row: Cell[]): [label: string, value: string][] {
  const cells = row.map(cellText).filter(Boolean);
  if (cells.length >= 2 && !cells[0].includes(":")) return [[normHeader(cells[0]), cells[1]]];
  return cells.flatMap((c) =>
    c.split("|").flatMap((part): [string, string][] => {
      const m = part.match(/^\s*([^:]{1,40}):\s*(.+?)\s*$/);
      return m ? [[normHeader(m[1]), m[2]]] : [];
    }),
  );
}

export interface TableParseResult {
  doc: DocumentData;
  headerRow: number;
  mapped: Partial<Record<Field, string>>;
}

/**
 * Parse a 2-D table: optional "Key, Value" metadata block, a header row,
 * item rows, then fee / tax / total rows in any order.
 */
export function parseTable(rows: Cell[][], kind: DocumentKind, source: DocumentSource, fileName?: string): TableParseResult {
  const clean = rows.map((r) => r.map((c) => (typeof c === "string" ? c.trim() : c)));
  let headerRow = -1;
  let columns: (Field | null)[] = [];
  const scanLimit = Math.min(clean.length, 25);
  for (let i = 0; i < scanLimit; i++) {
    const cols = clean[i].map((c) => fieldFor(normHeader(c)));
    const fields = new Set(cols.filter(Boolean));
    const hasMoney = fields.has("unitPrice") || fields.has("total");
    if (fields.size >= 3 && hasMoney && (fields.has("description") || fields.has("sku"))) {
      headerRow = i;
      // Several qty columns (ordered / shipped / billed): pick the one this document type means.
      const headers = clean[i].map((c) => normHeader(c));
      const qtyIdx = cols.flatMap((f, idx) => (f === "qty" ? [idx] : []));
      const prefer = kind === "INVOICE" ? /bill|invoic|ship/ : /order|\bord\b/;
      const qtyPick = qtyIdx.find((idx) => prefer.test(headers[idx])) ?? qtyIdx[0];
      // Otherwise the first column wins when two headers map to the same field.
      const seen = new Set<Field>();
      columns = cols.map((f, idx) => {
        if (!f || seen.has(f) || (f === "qty" && idx !== qtyPick)) return null;
        seen.add(f);
        return f;
      });
      break;
    }
  }
  if (headerRow === -1) {
    throw new Error(
      "Couldn't find a header row. Expected columns like SKU, Description, Qty, Unit Price and Total. Try a PDF instead, or download a sample CSV to see the format.",
    );
  }

  const meta: Partial<Record<MetaKey, string>> = {};
  const metaRank: Partial<Record<MetaKey, number>> = {};
  let letterhead = "";
  let seenText = false;
  for (const r of clean.slice(0, headerRow)) {
    const pairs = metaPairs(r);
    for (const [label, value] of pairs) {
      if (!meta.vendor && VENDOR_RE.test(label)) meta.vendor = value;
      for (const m of META[kind]) {
        if (m.re.test(label) && (metaRank[m.key] === undefined || m.rank < metaRank[m.key]!)) {
          meta[m.key] = value;
          metaRank[m.key] = m.rank;
        }
      }
    }
    // A lone company name at the top of the sheet is the vendor's letterhead.
    const texts = r.map(cellText).filter(Boolean);
    // A lone company name heading the sheet (or anything company-like above the table).
    const isFirstText = !seenText && texts.length > 0;
    if (texts.length) seenText = true;
    if (!pairs.length && !letterhead && texts.length === 1 && texts[0].length <= 80 && (COMPANY_RE.test(texts[0]) || (isFirstText && !/\d/.test(texts[0])))) {
      letterhead = texts[0];
    }
  }
  meta.vendor ??= letterhead || undefined;

  const mapped: Partial<Record<Field, string>> = {};
  columns.forEach((f, i) => {
    if (f) mapped[f] = String(clean[headerRow][i]);
  });
  const get = (r: Cell[], f: Field): Cell => {
    const idx = columns.indexOf(f);
    return idx >= 0 ? r[idx] : undefined;
  };

  const lineItems: LineItem[] = [];
  const fees: Fee[] = [];
  const warnings: string[] = [];
  let tax = 0;
  let taxRate: number | undefined;
  /** Running sum of parsed line items and fees, to catch unlabeled total rows. */
  let runningCents = 0;

  clean.slice(headerRow + 1).forEach((r, offset) => {
    if (r.every((c) => c === "" || c === null || c === undefined)) return;
    const sku = cellText(get(r, "sku"));
    const description = cellText(get(r, "description"));
    const typeText = cellText(get(r, "type"));
    // Label for fee/tax/total rows may sit in any text column.
    const label = description || sku || r.map(cellText).find((c) => c && parseNumber(c) === null) || "";
    const qtyCell = get(r, "qty");
    const qty = parseQty(qtyCell);
    const unitPrice = parseNumber(get(r, "unitPrice"));
    const total = parseNumber(get(r, "total"));
    const received = parseQty(get(r, "received"));
    const amount = total ?? (unitPrice !== null ? unitPrice * (qty ?? 1) : null);
    const rowNo = headerRow + offset + 2;

    // ---- Summary / footer rows: never line items --------------------------
    // (Excel saves cached =SUM() values, so a subtotal footer looks like a priced row.)
    const texts = r.map(cellText).filter((c) => c && parseNumber(c) === null);
    if (STRONG_TOTAL_RE.test(label) || texts.some((t) => STRONG_TOTAL_RE.test(t))) return;
    // A bare "Total…" label only counts as a footer without a SKU ("Total Control Spray" is a product).
    if (SUMMARY_RE.test(label) && !TAX_RE.test(label) && (!sku || /^total\W*$/i.test(label))) return;
    const isTax = /^tax$/i.test(typeText) || TAX_RE.test(label);
    if (!sku && !isTax && texts.some((t) => FOOTER_RE.test(t))) return;
    if (!sku && !isTax && amount !== null && runningCents > 0) {
      const cents = Math.round(amount * 100);
      if (cents === runningCents || cents === runningCents + Math.round(tax * 100)) {
        warnings.push(`Row ${rowNo}: skipped "${label || "(no label)"}" with no SKU; its amount equals the sum of the rows above (a total footer).`);
        return;
      }
    }
    if (isTax) {
      if (amount !== null) tax += amount;
      taxRate ??= parseRate(label);
      return;
    }
    const looksLikeFee = /fee|freight|shipping|charge/i.test(typeText) || (FEE_RE.test(label) && (!sku || (qty ?? 1) <= 1) && received === null);
    if (looksLikeFee) {
      if (amount !== null && amount !== 0) runningCents += Math.round(amount * 100);
      if (amount !== null && amount !== 0) fees.push({ id: `f${fees.length + 1}`, label, type: classifyFee(label), amount: round2(amount), ...(sku && sku !== label ? { code: sku } : {}) });
      return;
    }

    if (qty === null && unitPrice === null && total === null) return;
    if (!sku && !description) {
      warnings.push(`Row ${rowNo}: skipped a priced row with no SKU or description.`);
      return;
    }
    const ref = sku || description;
    let q: number;
    if (qty !== null) {
      q = qty;
    } else if (unitPrice !== null && total !== null && unitPrice !== 0) {
      // Never silent: a missing or unreadable qty is derived and called out for review.
      q = round4(total / unitPrice);
      warnings.push(`Row ${rowNo} (${ref}): ${isBlank(qtyCell) ? "no quantity" : `quantity "${cellText(qtyCell)}" isn't a number`}; derived ${q} from total ÷ unit price. Please verify.`);
    } else {
      q = 1;
      warnings.push(`Row ${rowNo} (${ref}): ${isBlank(qtyCell) ? "no quantity" : `quantity "${cellText(qtyCell)}" isn't a number`}; assumed 1. Please verify.`);
    }
    const p = unitPrice ?? (total !== null && q ? round4(total / q) : 0);
    const item: LineItem = { id: `l${lineItems.length + 1}`, sku, description, qty: q, unitPrice: p };
    if (received !== null && kind === "PO") item.receivedQty = received;
    if (total !== null) {
      item.statedTotal = total;
      if (Math.abs(Math.round(q * p * 100) - Math.round(total * 100)) > 1) {
        warnings.push(`Row ${rowNo} (${ref}): stated total $${total.toFixed(2)} ≠ ${q} × $${p}. PO Lens uses qty × unit price (was the qty edited without recalculating the total?).`);
      }
    }
    lineItems.push(item);
    runningCents += Math.round(q * p * 100);
  });

  if (!lineItems.length) throw new Error("No line items were found under the header row.");

  return {
    headerRow,
    mapped,
    doc: {
      kind,
      documentNumber: meta.documentNumber ?? "",
      vendor: meta.vendor ?? "",
      date: meta.date ?? "",
      lineItems,
      fees,
      tax: round2(tax),
      ...(taxRate !== undefined ? { taxRate } : {}),
      source,
      fileName,
      warnings,
    },
  };
}

/** Quantities: plain numbers, "1,000", or with a unit of measure ("45 EA", "12cs"). */
export function parseQty(v: Cell): number | null {
  const n = parseNumber(v);
  if (n !== null || typeof v !== "string") return n;
  const m = v.trim().match(/^(-?[\d,]*\.?\d+)\s*(ea|each|pcs?|pieces?|units?|cs|cases?|bx|box(es)?|pk|packs?|rolls?|rl|bg|bags?|dz|doz|pr|pairs?|ct|ft|lb|lbs)\.?$/i);
  return m ? parseNumber(m[1]) : null;
}

function isBlank(c: Cell) {
  return c === null || c === undefined || (typeof c === "string" && c.trim() === "");
}

function cellText(c: Cell): string {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).trim();
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}

/** Shape the Gemini route returns (validated server-side with zod). */
export interface ExtractedDocument {
  documentNumber: string;
  vendor: string;
  date: string;
  lineItems: { sku: string; description: string; qty: number | null; unitPrice: number | null; lineTotal: number | null; receivedQty: number | null }[];
  fees: { label: string; amount: number }[];
  tax: number;
  taxRate: number | null;
}

export function fromExtracted(x: ExtractedDocument, kind: DocumentKind, source: DocumentSource, fileName?: string): DocumentData {
  const warnings: string[] = [];
  const lineItems: LineItem[] = x.lineItems
    .filter((l) => l.description || l.sku)
    .map((l, i) => {
      // Missing values are derived here in TypeScript, never by the model.
      const qty = l.qty ?? (l.unitPrice && l.lineTotal !== null ? round4(l.lineTotal / l.unitPrice) : 1);
      const unitPrice = l.unitPrice ?? (l.lineTotal !== null && qty ? round4(l.lineTotal / qty) : 0);
      const item: LineItem = { id: `l${i + 1}`, sku: l.sku.trim(), description: l.description.trim(), qty, unitPrice };
      if (kind === "PO" && l.receivedQty !== null) item.receivedQty = l.receivedQty;
      if (l.lineTotal !== null) {
        item.statedTotal = l.lineTotal;
        if (Math.abs(Math.round(qty * unitPrice * 100) - Math.round(l.lineTotal * 100)) > 1) {
          warnings.push(`${item.sku || item.description}: printed total $${l.lineTotal.toFixed(2)} ≠ ${qty} × $${unitPrice}. PO Lens uses qty × unit price.`);
        }
      }
      return item;
    });
  return {
    kind,
    documentNumber: x.documentNumber,
    vendor: x.vendor,
    date: x.date,
    lineItems,
    fees: x.fees.filter((f) => f.amount !== 0).map((f, i) => ({ id: `f${i + 1}`, label: f.label, type: classifyFee(f.label), amount: round2(f.amount) })),
    tax: round2(x.tax),
    ...(x.taxRate !== null ? { taxRate: x.taxRate } : {}),
    source,
    fileName,
    warnings,
  };
}
