import { describe, expect, it } from "vitest";
import { descriptionSimilarity, itemSimilarity, pairItems, skuSimilarity } from "./match";
import { extendCents, isWithinTolerance, reconcile, toCents } from "./reconcile";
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

  it("applies amount and percent tolerances", () => {
    expect(isWithinTolerance(2000, { mode: "amount", value: 20 }, 0)).toBe(true);
    expect(isWithinTolerance(2001, { mode: "amount", value: 20 }, 0)).toBe(false);
    expect(isWithinTolerance(0, { mode: "amount", value: 0 }, 0)).toBe(true);
    expect(isWithinTolerance(500, { mode: "percent", value: 5 }, 10000)).toBe(true);
    expect(isWithinTolerance(501, { mode: "percent", value: 5 }, 10000)).toBe(false);
    expect(isWithinTolerance(1, { mode: "percent", value: 5 }, 0)).toBe(false);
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

  it("does not flag favorable pricing or partial invoices", () => {
    const po = doc({ kind: "PO", lineItems: [{ id: "1", sku: "S", description: "Pens", qty: 10, unitPrice: 2, receivedQty: 10 }] });
    const inv = doc({ kind: "INVOICE", lineItems: [{ id: "1", sku: "S", description: "Pens", qty: 6, unitPrice: 1.9 }] });
    const r = reconcile(po, inv);
    expect(r.lines[0].status).toBe("UNDER_BILLED");
    expect(r.status).toBe("APPROVED_FOR_PAYMENT");
  });
});

describe("demo scenarios", () => {
  it("A: $20 price creep + $45 fuel surcharge, tolerance clears only the price", () => {
    const { po, invoice } = getScenario("A");
    const strict = reconcile(po, invoice);
    expect(strict.status).toBe("HOLD_FOR_REVIEW");
    expect(byType(strict.lines, "PRICE_VARIANCE").map((d) => d.amountCents)).toEqual([2000]);
    expect(byType(strict.lines, "UNORDERED_FEE").map((d) => d.amountCents)).toEqual([4500]);
    expect(byType(strict.lines, "TAX_MISMATCH")).toHaveLength(0);
    expect(strict.flaggedLineCount).toBe(2);
    // Every invoice line found its PO line despite reworded SKUs/descriptions.
    expect(strict.lines.filter((l) => l.matchType === "UNMATCHED_INVOICE" && l.kind === "ITEM")).toHaveLength(0);

    const loose = reconcile(po, invoice, { mode: "amount", value: 20 });
    expect(loose.flaggedLineCount).toBe(1);
    expect(loose.status).toBe("HOLD_FOR_REVIEW");
    expect(reconcile(po, invoice, { mode: "amount", value: 25 }).status).toBe("HOLD_FOR_REVIEW");
  });

  it("B: bills 20 units that never arrived", () => {
    const { po, invoice } = getScenario("B");
    const r = reconcile(po, invoice);
    expect(r.status).toBe("HOLD_FOR_REVIEW");
    expect(byType(r.lines, "QTY_OVERBILLED").map((d) => d.amountCents)).toEqual([49200]);
    // Net variance includes the 6.25% sales tax on the unreceived goods.
    expect(r.totals.netVarianceCents).toBe(49200 + Math.round(49200 * 0.0625));
  });

  it("C: clean three-way match auto-approves with zero variance", () => {
    const { po, invoice } = getScenario("C");
    const r = reconcile(po, invoice);
    expect(r.status).toBe("APPROVED_FOR_PAYMENT");
    expect(r.totals.netVarianceCents).toBe(0);
    expect(r.totals.invoiceTotalCents).toBe(r.totals.poTotalCents);
    expect(r.discrepancyLineCount).toBe(0);
  });
});
