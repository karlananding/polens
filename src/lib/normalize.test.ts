import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";
import * as XLSX from "xlsx";
import { fromExtracted, parseNumber, parseTable, type Cell } from "./normalize";
import { disputeEmail } from "./outputs";
import { reconcile } from "./reconcile";
import { altInvoiceRows, buildAltInvoiceXlsx, buildInvoicePdf, poErpRows, readSampleTag } from "./sample-files";
import { SCENARIOS } from "./scenarios";

/** Write rows to a real .xlsx and read them back the way the browser does. */
function xlsxRoundTrip(rows: unknown[][]): Cell[][] {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
  const read = XLSX.read(XLSX.write(wb, { type: "array", bookType: "xlsx" }), { type: "array", cellDates: true, dense: true });
  return XLSX.utils.sheet_to_json<Cell[]>(read.Sheets[read.SheetNames[0]], { header: 1, defval: "", raw: true, blankrows: true });
}

describe("sample files", () => {
  const A = SCENARIOS[0];

  it("PO CSV uses the ERP column order exactly", () => {
    const header = poErpRows(A.po).find((r) => r[0] === "Line_No");
    expect(header).toEqual(["Line_No", "Item_SKU", "Product_Description", "Order_Qty", "Unit_Cost", "Line_Total"]);
  });

  it("alt invoice puts the header on row 5 with reordered columns", () => {
    const rows = altInvoiceRows(A.invoice, A.po.documentNumber);
    expect(rows[4]).toEqual(["Amount", "Qty_Shipped", "Item_Name", "Part_Code", "Price_Each"]);
    const parsed = parseTable(xlsxRoundTrip(rows), "INVOICE", "xlsx");
    expect(parsed.headerRow).toBe(4);
    expect(parsed.doc.documentNumber).toBe("APX-INV-30418");
    expect(parsed.doc.fees).toMatchObject([{ label: "Fuel & Freight Surcharge", type: "FUEL_SURCHARGE", amount: 45 }]);
  });

  it("builds a currency-formatted .xlsx with live formulas", async () => {
    const blob = await buildAltInvoiceXlsx(A.invoice, A.po.documentNumber);
    const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: "array", cellFormula: true });
    expect(wb.SheetNames).toEqual(["Packing Slip"]);
    const ws = wb.Sheets["Packing Slip"];
    expect(ws["A6"].f).toBe("B6*E6");
    expect(ws["A6"].v).toBe(620);
    expect(ws["A13"].f).toBe("SUM(A6:A11)");
    expect(ws["A14"].f).toBe("ROUND(SUM(A6:A10)*0.0825,2)");
    expect(ws["A14"].v).toBe(319.16);
  });

  describe("edited quantities (re-uploaded sample XLSX)", () => {
    /** Simulate editing Qty_Shipped on line 1 (Pro Widget, PO qty 50) and re-uploading. */
    async function reupload(qty: number | string, recalcAmount = false) {
      const blob = await buildAltInvoiceXlsx(A.invoice, A.po.documentNumber);
      const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      ws["B6"] = typeof qty === "number" ? { t: "n", v: qty } : { t: "s", v: qty };
      if (recalcAmount && typeof qty === "number") ws["A6"] = { t: "n", v: qty * 12.4 }; // what Excel's formula would cache
      const doc = parseTable(xlsxRoundTrip(XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true, blankrows: true })), "INVOICE", "xlsx").doc;
      return { doc, line: reconcile(A.po, doc).lines[0] };
    }

    it("lower qty → SHORT_BILLED with a QTY_SHORT finding", async () => {
      const { doc, line } = await reupload(45, true);
      expect(doc.lineItems[0].qty).toBe(45);
      expect(doc.warnings).toEqual([]);
      expect([line.po!.qty, line.invoice!.qty]).toEqual([50, 45]);
      expect(line.status).toBe("SHORT_BILLED");
      expect(line.discrepancies.map((d) => d.type)).toEqual(["QTY_SHORT"]);
    });

    it("higher qty → FLAGGED with QTY_OVERBILLED", async () => {
      const { line } = await reupload(55, true);
      expect(line.status).toBe("FLAGGED");
      expect(line.discrepancies.map((d) => d.type)).toEqual(["QTY_OVERBILLED"]);
    });

    it("qty typed as text or with a unit is still read exactly", async () => {
      expect((await reupload("45")).doc.lineItems[0].qty).toBe(45);
      expect((await reupload("45 EA")).doc.lineItems[0].qty).toBe(45);
      expect((await reupload("1,000")).doc.lineItems[0].qty).toBe(1000);
    });

    it("stale Amount after a qty edit is called out: AMOUNT_MISMATCH, qty still wins", async () => {
      const { doc, line } = await reupload(45);
      expect(doc.lineItems[0].qty).toBe(45);
      expect(doc.warnings?.[0]).toMatch(/stated total \$620\.00 ≠ 45 × \$12\.4/);
      expect(line.status).toBe("FLAGGED");
      expect(line.discrepancies.map((d) => d.type).sort()).toEqual(["AMOUNT_MISMATCH", "QTY_SHORT"]);
      expect(line.fields).toEqual(["QTY", "AMT"]);
    });

    describe("field codes for a single edited cell on line 1 (50 @ $12.40 = $620.00)", () => {
      async function edit(cells: { qty?: number; price?: number; amount?: number }) {
        const blob = await buildAltInvoiceXlsx(A.invoice, A.po.documentNumber);
        const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        if (cells.qty !== undefined) ws["B6"] = { t: "n", v: cells.qty };
        if (cells.price !== undefined) ws["E6"] = { t: "n", v: cells.price };
        if (cells.amount !== undefined) ws["A6"] = { t: "n", v: cells.amount };
        const doc = parseTable(xlsxRoundTrip(XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true, blankrows: true })), "INVOICE", "xlsx").doc;
        return reconcile(A.po, doc).lines;
      }

      it("untouched file: line 1 has no field codes", async () => {
        expect((await edit({}))[0].fields).toEqual([]);
      });

      it("Amount only → AMT", async () => {
        const [l] = await edit({ amount: 700 });
        expect(l.fields).toEqual(["AMT"]);
        expect(l.status).toBe("FLAGGED");
        expect(l.diffs.statedVsComputedCents).toBe(8000);
      });

      it("Qty (recalculated) → QTY + AMT", async () => {
        const [l] = await edit({ qty: 55, amount: 55 * 12.4 });
        expect(l.fields).toEqual(["QTY", "AMT"]);
        expect(l.diffs.qty).toBe(5);
      });

      it("Unit price (recalculated) → PRICE + AMT", async () => {
        const [l] = await edit({ price: 12.9, amount: 50 * 12.9 });
        expect(l.fields).toEqual(["PRICE", "AMT"]);
        expect(l.diffs.price).toBeCloseTo(0.5, 6);
        expect(l.diffs.amountCents).toBe(2500);
      });

      it("an edit to line 1 leaves the clean lines without codes", async () => {
        const lines = await edit({ amount: 700 });
        const glv = lines.find((l) => l.po?.sku === "GLV-NIT-L")!;
        expect(glv.fields).toEqual([]);
      });
    });

    it("an unreadable qty is never silently defaulted", async () => {
      const { doc } = await reupload("about forty");
      expect(doc.warnings?.[0]).toMatch(/quantity "about forty" isn't a number; derived 50 from total ÷ unit price\. Please verify/);
    });
  });

  it("generates a text-based vendor PDF carrying the sample tag", async () => {
    const bytes = new Uint8Array(await buildInvoicePdf(A.invoice, A.po.documentNumber, "A"));
    // PDF string literals escape parentheses, e.g. (Rate \(\$\)) Tj
    const text = new TextDecoder("latin1").decode(bytes).replace(/\\([()\\])/g, "$1");
    expect(text.startsWith("%PDF-")).toBe(true);
    for (const s of ["Description of Goods", "Catalog #", "Billed Units", "Rate ($)", "Extended Amount", "Pro Widget - Black", "Fuel & Freight Surcharge", "Net 30", "BILL TO", "SHIP TO"]) {
      expect(text).toContain(s);
    }
    expect(readSampleTag(bytes)).toEqual({ scenarioId: "A", kind: "INVOICE" });
    expect(readSampleTag(new TextEncoder().encode("%PDF-1.4 nothing here"))).toBeNull();
  });
});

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
  it("round-trips every scenario: ERP CSV PO + reordered alt XLSX invoice reconcile identically", () => {
    for (const s of SCENARIOS) {
      const po = parseTable(Papa.parse<string[]>(toCsv(poErpRows(s.po))).data, "PO", "csv").doc;
      const inv = parseTable(xlsxRoundTrip(altInvoiceRows(s.invoice, s.po.documentNumber)), "INVOICE", "xlsx").doc;
      expect(inv.vendor).toBe(s.invoice.vendor);
      expect(inv.date).toBe(s.invoice.date);
      expect(inv.lineItems.map((l) => [l.sku, l.description, l.qty, l.unitPrice])).toEqual(
        s.invoice.lineItems.map((l) => [l.sku, l.description, l.qty, l.unitPrice]),
      );
      expect(inv.warnings).toEqual([]);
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
    const ws = XLSX.utils.aoa_to_sheet(poErpRows(s.po).map((r) => r.map((c) => (typeof c === "string" && /^\d+\.\d+$/.test(c) ? Number(c) : (c ?? "")))));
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
    expect(email.body).toContain("Fuel & Freight Surcharge");
    expect(email.body).not.toContain("DRV-IMP20V");
    expect(email.subject).toContain("$45.00");
    const strict = disputeEmail(reconcile(s.po, s.invoice), s.po, s.invoice)!;
    expect(strict.subject).toContain("$66.65"); // $20 + $45 + 8.25% tax on the $20
    expect(strict.body).toContain("Undisputed balance: $4,166.11");
    expect(disputeEmail(reconcile(SCENARIOS[2].po, SCENARIOS[2].invoice), SCENARIOS[2].po, SCENARIOS[2].invoice)).toBeNull();
  });
});
