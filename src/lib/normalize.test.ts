import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";
import * as XLSX from "xlsx";
import { fromExtracted, parseNumber, parseTable, type Cell } from "./normalize";
import { disputeEmail, documentToRows } from "./outputs";
import { reconcile } from "./reconcile";
import { SCENARIOS } from "./scenarios";

describe("parseNumber", () => {
  it.each([
    ["$1,234.50", 1234.5],
    ["(12.00)", -12],
    ["-3", -3],
    ["USD 7.10", 7.1],
    ["", null],
    ["n/a", null],
    [42, 42],
  ])("%s → %s", (input, out) => expect(parseNumber(input)).toBe(out));
});

describe("parseTable", () => {
  it("round-trips every sample scenario through CSV with identical reconciliation", () => {
    for (const s of SCENARIOS) {
      const parse = (doc: typeof s.po) => parseTable(Papa.parse<string[]>(toCsv(documentToRows(doc))).data, doc.kind, "csv").doc;
      const po = parse(s.po);
      const inv = parse(s.invoice);
      expect(po.documentNumber).toBe(s.po.documentNumber);
      expect(inv.documentNumber).toBe(s.invoice.documentNumber);
      expect(po.vendor).toBe(s.po.vendor);
      expect(po.lineItems.map((l) => [l.sku, l.qty, l.unitPrice, l.receivedQty])).toEqual(
        s.po.lineItems.map((l) => [l.sku, l.qty, l.unitPrice, l.receivedQty]),
      );
      expect(inv.fees.map((f) => [f.type, f.amount])).toEqual(s.invoice.fees.map((f) => [f.type, f.amount]));
      expect(po.taxRate).toBe(s.po.taxRate);
      expect(inv.tax).toBe(s.invoice.tax);
      expect(po.warnings).toEqual([]);

      const a = reconcile(s.po, s.invoice);
      const b = reconcile(po, inv);
      expect(b.status).toBe(a.status);
      expect(b.totals).toEqual(a.totals);
    }
  });

  it("handles vendor-style headers, $ formatting, fee and summary rows", () => {
    const rows = [
      ["Invoice No.", "INV-1"],
      ["Supplier", "Acme"],
      [],
      ["Part #", "Item Description", "UOM", "Qty Ordered", "Qty Shipped", "Price Each", "Ext. Amount"],
      ["P-1", "Widget", "EA", "10", "8", "$5.00", "$40.00"],
      ["", "Shipping & Handling", "", "", "", "", "$12.50"],
      ["", "Fuel Surcharge", "", "", "", "", "4.00"],
      ["", "Subtotal", "", "", "", "", "$56.50"],
      ["", "Sales Tax 6%", "", "", "", "", "$2.40"],
      ["", "Total Due", "", "", "", "", "$58.90"],
    ];
    const { doc } = parseTable(rows, "INVOICE", "csv");
    expect(doc.documentNumber).toBe("INV-1");
    expect(doc.vendor).toBe("Acme");
    expect(doc.lineItems).toHaveLength(1);
    expect(doc.lineItems[0]).toMatchObject({ sku: "P-1", qty: 8, unitPrice: 5 });
    expect(doc.fees.map((f) => f.type)).toEqual(["FREIGHT", "FUEL_SURCHARGE"]);
    expect(doc.tax).toBe(2.4);
    expect(doc.taxRate).toBe(6);
  });

  it("warns when a printed line total disagrees with qty × price", () => {
    const { doc } = parseTable(
      [
        ["SKU", "Description", "Qty", "Unit Price", "Total"],
        ["A", "Thing", "3", "10", "35"],
      ],
      "INVOICE",
      "csv",
    );
    expect(doc.warnings?.[0]).toMatch(/stated total/);
  });

  it("reads an .xlsx workbook the same way the browser does", () => {
    const s = SCENARIOS[1];
    const ws = XLSX.utils.aoa_to_sheet(documentToRows(s.po).map((r) => r.map((c) => (typeof c === "string" && /^\d+\.\d+$/.test(c) ? Number(c) : (c ?? "")))));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Cover sheet"]]), "Cover");
    XLSX.utils.book_append_sheet(wb, ws, "PO");
    const read = XLSX.read(XLSX.write(wb, { type: "array", bookType: "xlsx" }), { type: "array", cellDates: true, dense: true });
    const rows = XLSX.utils.sheet_to_json<Cell[]>(read.Sheets["PO"], { header: 1, defval: "", raw: true, blankrows: true });
    const { doc } = parseTable(rows, "PO", "xlsx");
    expect(doc.lineItems[0]).toMatchObject({ sku: "STR-18-80G", qty: 100, receivedQty: 80, unitPrice: 24.6 });
    expect(reconcile(doc, s.invoice).totals).toEqual(reconcile(s.po, s.invoice).totals);
  });

  it("rejects tables with no recognizable header", () => {
    expect(() => parseTable([["hello", "world"]], "PO", "csv")).toThrow(/header row/);
  });
});

describe("fromExtracted", () => {
  it("classifies AI-extracted fees and drops receivedQty on invoices", () => {
    const doc = fromExtracted(
      {
        documentNumber: "INV-9",
        vendor: "V",
        date: "2026-11-01",
        lineItems: [{ sku: "A", description: "Thing", qty: 2, unitPrice: 3, lineTotal: 6, receivedQty: 2 }],
        fees: [{ label: "Fuel surcharge", amount: 9 }],
        tax: 0.5,
        taxRate: null,
      },
      "INVOICE",
      "pdf",
    );
    expect(doc.lineItems[0].receivedQty).toBeUndefined();
    expect(doc.fees[0].type).toBe("FUEL_SURCHARGE");
    expect(doc.taxRate).toBeUndefined();
  });
});

describe("disputeEmail", () => {
  it("itemizes only over-tolerance discrepancies", () => {
    const s = SCENARIOS[0];
    const r = reconcile(s.po, s.invoice, { mode: "amount", value: 20 });
    const email = disputeEmail(r, s.po, s.invoice)!;
    expect(email.body).toContain("Fuel Surcharge");
    expect(email.body).not.toContain("TNRCF258X");
    expect(email.subject).toContain("$45.00");
    const strict = disputeEmail(reconcile(s.po, s.invoice), s.po, s.invoice)!;
    expect(strict.subject).toContain("$66.65"); // $20 + $45 + 8.25% tax on the $20
    expect(strict.body).toContain("Undisputed balance: $7,284.65");
    expect(disputeEmail(reconcile(SCENARIOS[2].po, SCENARIOS[2].invoice), SCENARIOS[2].po, SCENARIOS[2].invoice)).toBeNull();
  });
});
