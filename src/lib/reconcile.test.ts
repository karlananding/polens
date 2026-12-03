import { describe, expect, it } from "vitest";
import { descriptionSimilarity, itemSimilarity, pairItems, skuSimilarity } from "./match";
import { extendCents, reconcile, toCents } from "./reconcile";
import { getScenario } from "./scenarios";
import type { DocumentData, ReconciledLine } from "./types";

function doc(partial: Partial<DocumentData> & Pick<DocumentData, "kind">): DocumentData {
  return { documentNumber: "X", vendor: "V", date: "", lineItems: [], fees: [], tax: 0, source: "csv", ...partial };
}

const byType = (lines: ReconciledLine[], type: string) => lines.flatMap((l) => l.discrepancies).filter((d) => d.type === type);

describe("money helpers", () => {
  it("avoids float drift when converting and extending", () => {
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(54.99)).toBe(5499);
    expect(extendCents(40, 54.99)).toBe(219960);
    expect(extendCents(3, 0.035)).toBe(11); // 10.5¢ rounds half-up
    expect(extendCents(1000, 0.0349)).toBe(3490);
  });
});

describe("fuzzy matching", () => {
  it("normalizes SKU punctuation and vendor prefixes", () => {
    expect(skuSimilarity("HP-CF258X", "hpcf258x")).toBe(1);
    expect(skuSimilarity("CF258X", "ACME-CF258X")).toBeGreaterThan(0.9);
    expect(skuSimilarity("ABC-100", "XYZ-999")).toBeLessThan(0.4);
  });

  it("scores reworded descriptions", () => {
    expect(descriptionSimilarity("Copy Paper 8.5x11, 20lb, 10 Reams/Case", "8.5 x 11 Copy Paper 20lb, Case of 10 Reams")).toBeGreaterThan(0.7);
    expect(descriptionSimilarity("Copy Paper", "Mesh Task Chair")).toBe(0);
  });

  it("matches by description when SKUs are missing", () => {
    expect(itemSimilarity({ sku: "", description: "Thermal Labels 4x6" }, { sku: "", description: "4x6 Thermal Labels" })).toBe(1);
  });

  it("pairs one-to-one, most confident first", () => {
    const po = [
      { sku: "A-1", description: "Blue pens" },
      { sku: "A-2", description: "Black pens" },
    ];
    const inv = [
      { sku: "A2", description: "Pens, black" },
      { sku: "A1", description: "Pens, blue" },
    ];
    const pairs = pairItems(po, inv).sort((a, b) => a.poIndex - b.poIndex);
    expect(pairs.map((p) => [p.poIndex, p.invIndex])).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });
});

describe("reconcile()", () => {
  it("flags a unit price increase on matched lines", () => {
    const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "SKU-1", description: "Widget", qty: 10, unitPrice: 5 }] });
    const inv = doc({ kind: "INVOICE", lineItems: [{ id: "1", sku: "SKU1", description: "Widget", qty: 10, unitPrice: 5.25 }] });
    const r = reconcile(po, inv);
    const [line] = r.lines;
    expect(line.matchType).toBe("FUZZY");
    expect(line.varianceCents).toBe(250);
    expect(byType(r.lines, "PRICE_VARIANCE")[0].amountCents).toBe(250);
    expect(r.status).toBe("HOLD_FOR_REVIEW");
  });

  it("caps billable qty at the received qty (3-way match) without double counting", () => {
    const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "S", description: "Wrap", qty: 100, unitPrice: 24.6, receivedQty: 80 }] });
    const inv = doc({ kind: "INVOICE", lineItems: [{ id: "1", sku: "S", description: "Wrap", qty: 100, unitPrice: 25 }] });
    const r = reconcile(po, inv);
    const line = r.lines[0];
    const price = byType(r.lines, "PRICE_VARIANCE")[0].amountCents;
    const qty = byType(r.lines, "QTY_OVERBILLED")[0].amountCents;
    expect(price).toBe(3200); // 80 × $0.40
    expect(qty).toBe(50000); // 20 × $25
    expect(price + qty).toBe(line.varianceCents);
    expect(line.varianceCents).toBe(250000 - 196800);
  });

  it("treats unmatched invoice lines and fees as unordered", () => {
    const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "S", description: "Chair", qty: 1, unitPrice: 100 }], fees: [{ id: "f", label: "Freight", type: "FREIGHT", amount: 20 }] });
    const inv = doc({
      kind: "INVOICE",
      lineItems: [
        { id: "1", sku: "S", description: "Chair", qty: 1, unitPrice: 100 },
        { id: "2", sku: "ZZ-9", description: "Assembly service", qty: 1, unitPrice: 75 },
      ],
      fees: [
        { id: "f1", label: "Shipping & Freight", type: "FREIGHT", amount: 30 },
        { id: "f2", label: "Fuel Surcharge", type: "FUEL_SURCHARGE", amount: 12.5 },
      ],
    });
    const r = reconcile(po, inv);
    expect(byType(r.lines, "UNORDERED_FEE").map((d) => d.amountCents).sort((a, b) => a - b)).toEqual([1000, 1250, 7500]);
    expect(r.totals.netVarianceCents).toBe(9750);
  });

  it("flags tax charged at the wrong rate but not one-cent rounding", () => {
    const lines = [{ id: "1", sku: "S", description: "Desk", qty: 3, unitPrice: 333.33 }];
    const po = doc({ kind: "PO", lineItems: lines, taxRate: 8 });
    expect(byType(reconcile(po, doc({ kind: "INVOICE", lineItems: lines, tax: 80.0 })).lines, "TAX_MISMATCH")).toHaveLength(0);
    const wrong = reconcile(po, doc({ kind: "INVOICE", lineItems: lines, tax: 95.0 }));
    const [tax] = byType(wrong.lines, "TAX_MISMATCH");
    expect(tax.amountCents).toBe(1500);
    expect(wrong.status).toBe("HOLD_FOR_REVIEW");
  });

  it("derives the tax rate from PO amounts when no rate is stated", () => {
    const lines = [{ id: "1", sku: "S", description: "Desk", qty: 1, unitPrice: 1000 }];
    const po = doc({ kind: "PO", lineItems: lines, tax: 60 });
    const r = reconcile(po, doc({ kind: "INVOICE", lineItems: lines, tax: 60 }));
    expect(r.expectedTaxRate).toBeCloseTo(6);
    expect(r.status).toBe("APPROVED_FOR_PAYMENT");
  });

  it("flags tax when the PO has none", () => {
    const lines = [{ id: "1", sku: "S", description: "Desk", qty: 1, unitPrice: 1000 }];
    const po = doc({ kind: "PO", lineItems: lines, taxRate: undefined, tax: 0 });
    const r = reconcile(po, doc({ kind: "INVOICE", lineItems: lines, tax: 70 }));
    expect(byType(r.lines, "TAX_MISMATCH")[0].amountCents).toBe(7000);
  });

  it("strict: a price below the PO is still a discrepancy and holds", () => {
    const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "S", description: "Pens", qty: 10, unitPrice: 2 }] });
    const inv = doc({ kind: "INVOICE", lineItems: [{ id: "1", sku: "S", description: "Pens", qty: 10, unitPrice: 1.9 }] });
    const r = reconcile(po, inv);
    expect(r.lines[0].status).toBe("FLAGGED");
    expect(r.lines[0].fields).toEqual(["PRICE", "AMT"]);
    expect(byType(r.lines, "PRICE_VARIANCE")[0].amountCents).toBe(-100);
    expect(r.status).toBe("HOLD_FOR_REVIEW");
  });

  it("strict: even a one-cent amount difference holds; float noise does not", () => {
    const line = (unitPrice: number) => [{ id: "1", sku: "S", description: "Bolt", qty: 3, unitPrice }];
    const po = doc({ kind: "PO", lineItems: line(0.1) });
    expect(reconcile(po, doc({ kind: "INVOICE", lineItems: line(0.1 + 0.2 - 0.2) })).status).toBe("APPROVED_FOR_PAYMENT");
    const cent = reconcile(po, doc({ kind: "INVOICE", lineItems: line(0.1033334) }));
    expect(cent.status).toBe("HOLD_FOR_REVIEW");
    expect(cent.lines[0].fields).toContain("PRICE");
  });

  it("strict: a PO line missing from the invoice is flagged MISSING and holds", () => {
    const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "A-1", description: "Chair", qty: 1, unitPrice: 100 }, { id: "2", sku: "B-2", description: "Lamp", qty: 2, unitPrice: 40 }] });
    const inv = doc({ kind: "INVOICE", lineItems: [{ id: "1", sku: "A-1", description: "Chair", qty: 1, unitPrice: 100 }] });
    const r = reconcile(po, inv);
    const missing = r.lines.find((l) => l.matchType === "UNMATCHED_PO")!;
    expect(missing.status).toBe("FLAGGED");
    expect(missing.fields).toEqual(["MISSING"]);
    expect([r.flaggedLineCount, r.matchedLineCount]).toEqual([1, 1]);
    expect(r.status).toBe("HOLD_FOR_REVIEW");
  });

  it("flags short billing as QTY_SHORT and holds (strict)", () => {
    const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "S", description: "Pens", qty: 50, unitPrice: 12.4 }] });
    const inv = doc({ kind: "INVOICE", lineItems: [{ id: "1", sku: "S", description: "Pens", qty: 45, unitPrice: 12.4 }] });
    const r = reconcile(po, inv);
    const [line] = r.lines;
    expect(line.status).toBe("FLAGGED");
    expect(line.discrepancies).toMatchObject([{ type: "QTY_SHORT", amountCents: -6200 }]);
    expect(line.discrepancies[0].detail).toMatch(/Billed 45 of 50 ordered: 5 units \(\$62\.00\) still open/);
    expect(r.status).toBe("HOLD_FOR_REVIEW");
    expect(r.countsByType.QTY_SHORT).toBe(1);
  });

  it("MATCHED only on an exact match; anything else holds (randomized)", () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    for (let i = 0; i < 2000; i++) {
      const poQty = pick([1, 5, 10, 50, 100]);
      const poPrice = pick([0.035, 1.9, 12.4, 189]);
      const invQty = pick([poQty, poQty, poQty - 1, poQty + 1, 0]);
      const invPrice = pick([poPrice, poPrice, poPrice + 0.01, poPrice - 0.01, poPrice + 0.0005]);
      const received = pick([undefined, poQty, Math.max(0, poQty - 1)]);
      const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "S-1", description: "Thing", qty: poQty, unitPrice: poPrice, receivedQty: received }] });
      const inv = doc({ kind: "INVOICE", lineItems: [{ id: "1", sku: "S-1", description: "Thing", qty: invQty, unitPrice: invPrice }] });
      const r = reconcile(po, inv);
      const line = r.lines.find((l) => l.kind === "ITEM")!;
      const exact = invQty === poQty && invPrice === poPrice && (received === undefined || invQty <= received);
      expect(line.status).toBe(exact ? "MATCHED" : "FLAGGED");
      expect(r.status).toBe(exact ? "APPROVED_FOR_PAYMENT" : "HOLD_FOR_REVIEW");
      if (invQty > poQty) expect(line.discrepancies.some((d) => d.type === "QTY_OVERBILLED")).toBe(true);
      if (invQty < poQty) expect(line.discrepancies.some((d) => d.type === "QTY_SHORT")).toBe(true);
    }
  });
});

describe("demo scenarios", () => {
  it("Hold for Review: price creep, over-billed qty and an unapproved surcharge", () => {
    const { po, invoice } = getScenario("hold");
    const strict = reconcile(po, invoice);
    expect(strict.status).toBe("HOLD_FOR_REVIEW");
    expect(byType(strict.lines, "PRICE_VARIANCE").map((d) => d.amountCents)).toEqual([2000]);
    expect(byType(strict.lines, "QTY_OVERBILLED").map((d) => d.amountCents)).toEqual([7500]);
    expect(byType(strict.lines, "UNORDERED_FEE").map((d) => d.amountCents)).toEqual([4500]);
    expect(byType(strict.lines, "TAX_MISMATCH")).toHaveLength(0);
    expect(strict.flaggedLineCount).toBe(3);
    // Every invoice line found its PO line despite reworded SKUs/descriptions.
    expect(strict.lines.filter((l) => l.matchType === "UNMATCHED_INVOICE" && l.kind === "ITEM")).toHaveLength(0);
    const coded = strict.lines.filter((l) => l.fields.length).map((l) => l.fields);
    expect(coded).toEqual([["PRICE", "AMT"], ["QTY", "AMT"], ["UNORDERED", "AMT"]]);

    expect(strict.matchedLineCount).toBe(strict.lines.length - 3);
  });

  it("Auto-Approved: clean three-way match with zero variance", () => {
    const { po, invoice } = getScenario("approved");
    const r = reconcile(po, invoice);
    expect(r.status).toBe("APPROVED_FOR_PAYMENT");
    expect(r.totals.netVarianceCents).toBe(0);
    expect(r.totals.invoiceTotalCents).toBe(r.totals.poTotalCents);
    expect(r.flaggedLineCount).toBe(0);
    expect(r.lines.flatMap((l) => l.fields)).toEqual([]);
    expect(po.lineItems.every((l) => l.receivedQty === l.qty)).toBe(true);
  });
});
