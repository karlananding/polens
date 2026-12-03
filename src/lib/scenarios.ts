/**
 * One-click demo scenarios. Every company, document number and amount here is
 * fictional. Invoice tax is computed from the line items so the "clean"
 * scenarios are internally consistent to the cent.
 */

import type { DocumentData, Fee, LineItem } from "./types";

export type ScenarioId = "hold" | "approved";

export interface Scenario {
  id: ScenarioId;
  title: string;
  tagline: string;
  expected: string;
  po: DocumentData;
  invoice: DocumentData;
}

type Row = [sku: string, description: string, qty: number, unitPrice: number, receivedQty?: number];

function items(prefix: string, rows: Row[]): LineItem[] {
  return rows.map(([sku, description, qty, unitPrice, receivedQty], i) => ({
    id: `${prefix}${i + 1}`,
    sku,
    description,
    qty,
    unitPrice,
    ...(receivedQty !== undefined ? { receivedQty } : {}),
  }));
}

function fees(prefix: string, rows: [label: string, type: Fee["type"], amount: number][]): Fee[] {
  return rows.map(([label, type, amount], i) => ({ id: `${prefix}f${i + 1}`, label, type, amount }));
}

/** Sales tax on merchandise only, half-up to the cent. */
function taxOn(lines: LineItem[], ratePct: number): number {
  const merchCents = lines.reduce((sum, l) => sum + Math.round(l.qty * l.unitPrice * 100), 0);
  return Math.round((merchCents * ratePct) / 100) / 100;
}

function doc(base: Omit<DocumentData, "tax" | "source">, ratePct: number): DocumentData {
  return { ...base, tax: taxOn(base.lineItems, ratePct), source: "sample" };
}

// ---------------------------------------------------------------------------
// Hold for Review: $2 unit price creep, 4 boxes of gloves over-billed and an
// unapproved fuel & freight surcharge. This is also the downloadable sample
// set (ERP CSV PO + vendor XLSX invoice), so the vendor side deliberately
// rewords descriptions and reformats one catalog number.
// ---------------------------------------------------------------------------
const A_RATE = 8.25;
const aPo = doc(
  {
    kind: "PO",
    documentNumber: "PO-2026-1147",
    vendor: "Apex Industrial Supply Co.",
    date: "2026-11-02",
    taxRate: A_RATE,
    lineItems: items("a-po-", [
      ["APX-WP-100BK", "Widget Pro - Blk", 50, 12.4],
      ["DRV-IMP-20V", "Cordless Impact Driver Kit, 20V", 10, 189.0],
      ["GLV-NIT-L", "Nitrile Work Gloves, Large, 100/Box", 40, 18.75],
      ["SAF-GLS-CLR", "Safety Glasses, Clear Anti-Fog", 60, 6.25],
      ["TAPE-DUCT-2", "Duct Tape 2in x 60yd, Silver", 24, 8.9],
    ]),
    // Freight terms: FOB Destination, prepaid & included. No freight is approved.
    fees: [],
  },
  A_RATE,
);
const aInv = doc(
  {
    kind: "INVOICE",
    documentNumber: "APX-INV-30418",
    vendor: "Apex Industrial Supply Co.",
    date: "2026-11-14",
    lineItems: items("a-inv-", [
      ["APX-WP-100BK", "Pro Widget - Black", 50, 12.4],
      ["DRV-IMP20V", "20V Impact Driver Kit (Cordless)", 10, 191.0],
      ["GLV-NIT-L", "Nitrile Gloves - Lg (100 ct)", 44, 18.75],
      ["SAF-GLS-CLR", "Anti-Fog Safety Glasses - Clr", 60, 6.25],
      ["TAPE-DUCT-2", "Duct Tape 2\" x 60 yd Slvr", 24, 8.9],
    ]),
    fees: fees("a-inv-", [["Fuel & Freight Surcharge", "FUEL_SURCHARGE", 45.0]]),
  },
  A_RATE,
);

// ---------------------------------------------------------------------------
// Auto-Approved: clean three-way match (PO = receipt = invoice)
// ---------------------------------------------------------------------------
const C_RATE = 7.0;
const cPo = doc(
  {
    kind: "PO",
    documentNumber: "PO-2026-1203",
    vendor: "Bayside Janitorial & Breakroom Co.",
    date: "2026-11-09",
    taxRate: C_RATE,
    lineItems: items("c-po-", [
      ["BRK-COF-2LB", "Medium Roast Ground Coffee, 2 lb Bag", 24, 21.5, 24],
      ["BRK-CUP-12", "Insulated Paper Cups 12oz, 1,000 ct", 6, 74.0, 6],
      ["JAN-TT-12", "Multifold Paper Towels, 16 Packs", 18, 39.95, 18],
      ["JAN-LNR-33", "Trash Can Liners 33 Gal, 250 ct", 10, 42.1, 10],
    ]),
    fees: fees("c-po-", [["Delivery", "FREIGHT", 35.0]]),
  },
  C_RATE,
);
const cInv = doc(
  {
    kind: "INVOICE",
    documentNumber: "BJB-55120",
    vendor: "Bayside Janitorial & Breakroom Co.",
    date: "2026-11-16",
    lineItems: items("c-inv-", [
      ["BRK-COF-2LB", "Ground Coffee Medium Roast 2lb", 24, 21.5],
      ["BRK-CUP-12", "12 oz Insulated Paper Cups (1000/case)", 6, 74.0],
      ["JAN-TT-12", "Multi-Fold Paper Towels - 16 pk", 18, 39.95],
      ["JAN-LNR-33", "33 Gallon Can Liners, 250/Case", 10, 42.1],
    ]),
    fees: fees("c-inv-", [["Delivery Charge", "FREIGHT", 35.0]]),
  },
  C_RATE,
);

export const SCENARIOS: Scenario[] = [
  {
    id: "hold",
    title: "Hold for Review",
    tagline: "$2/unit price hike, 4 boxes over-billed and an unapproved $45 fuel & freight surcharge",
    expected: "Hold for review",
    po: aPo,
    invoice: aInv,
  },
  {
    id: "approved",
    title: "Auto-Approved",
    tagline: "Clean 3-way match: PO, receiving and invoice agree to the cent",
    expected: "Auto-approved",
    po: cPo,
    invoice: cInv,
  },
];

export const DEFAULT_SCENARIO: ScenarioId = "hold";

export function getScenario(id: ScenarioId): Scenario {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown scenario ${id}`);
  return { ...s, po: structuredClone(s.po), invoice: structuredClone(s.invoice) };
}
