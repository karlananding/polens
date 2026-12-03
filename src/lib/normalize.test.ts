import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";
import * as XLSX from "xlsx";
import { fromExtracted, parseNumber, parseTable, type Cell } from "./normalize";
import { disputeEmail } from "./outputs";
import { reconcile } from "./reconcile";
import { altInvoiceRows, buildAltInvoiceXlsx, poErpRows } from "./sample-files";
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
    expect(ws["A14"].v).toBe(325.35);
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

    it("lower qty → FLAGGED with a QTY_SHORT finding", async () => {
      const { doc, line } = await reupload(45, true);
      expect(doc.lineItems[0].qty).toBe(45);
      expect(doc.warnings).toEqual([]);
      expect([line.po!.qty, line.invoice!.qty]).toEqual([50, 45]);
      expect(line.status).toBe("FLAGGED");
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
        const clean = lines.find((l) => l.po?.sku === "SAF-GLS-CLR")!;
        expect(clean.fields).toEqual([]);
      });
    });

    it("an unreadable qty is never silently defaulted", async () => {
      const { doc } = await reupload("about forty");
      expect(doc.warnings?.[0]).toMatch(/quantity "about forty" isn't a number; derived 50 from total ÷ unit price\. Please verify/);
    });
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
    expect(doc.lineItems[0]).toMatchObject({ sku: "BRK-COF-2LB", qty: 24, receivedQty: 24, unitPrice: 21.5 });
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
  it("itemizes every flagged discrepancy", () => {
    const s = SCENARIOS[0];
    const strict = disputeEmail(reconcile(s.po, s.invoice), s.po, s.invoice)!;
    expect(strict.subject).toContain("$147.84"); // $20 + $75 + $45 + 8.25% tax on $95 of goods
    expect(strict.body).toContain("Undisputed balance: $4,166.11");
    for (const s2 of ["Fuel & Freight Surcharge", "DRV-IMP20V", "GLV-NIT-L"]) expect(strict.body).toContain(s2);
    expect(disputeEmail(reconcile(SCENARIOS[1].po, SCENARIOS[1].invoice), SCENARIOS[1].po, SCENARIOS[1].invoice)).toBeNull();
  });
});

describe("summary / footer rows", () => {
  // 15 line items; line 3 is 120 @ $45.00. With 120 → 100 the items sum to $22,560.00.
  const ITEMS: [string, string, number, number][] = [
    ["HX-100", "Hex Bolt M8 x 40 (box)", 10, 100], ["HX-110", "Hex Nut M8 (box)", 10, 110], ["FW-450", "Flat Washer M8 (box)", 120, 45],
    ["SC-130", "Socket Cap Screw M6", 10, 130], ["AN-140", "Wedge Anchor 1/2in", 10, 140], ["TH-150", "Threaded Rod 3/8in x 6ft", 10, 150],
    ["UB-160", "U-Bolt 2in Pipe", 10, 160], ["EB-170", "Eye Bolt 1/2in", 10, 170], ["TB-180", "Turnbuckle Hook/Eye", 10, 180],
    ["CL-190", "Wire Rope Clip 3/8in", 10, 190], ["SH-100", "Shackle 5/8in", 10, 100], ["CH-250", "Proof Coil Chain 3/8in (ft)", 10, 250],
    ["LW-003", "Lock Washer M8", 10, 3], ["CP-003", "Cotter Pin 1/8in", 10, 3], ["RV-120", "Pop Rivet Kit 3/16in", 10, 120],
  ];

  /** A vendor sheet as Excel saves it: formulas plus cached values, footer rows with no Part_Code. */
  function excelSaved(editedQty: number, footer: (first: number, last: number, sum: number) => unknown[][]): Cell[][] {
    const rows: unknown[][] = [["Northwind Fasteners Inc."], ["Invoice #: NWF-8812 | PO: PO-2026-2001"], [], ["Amount", "Qty_Shipped", "Item_Name", "Part_Code", "Price_Each"]];
    const items = ITEMS.map(([sku, d, q, p]) => [sku, d, sku === "FW-450" ? editedQty : q, p] as const);
    for (const [sku, d, q, p] of items) rows.push([q * p, q, d, sku, p]);
    const sum = items.reduce((s, [, , q, p]) => s + q * p, 0);
    rows.push([], ...footer(5, 4 + items.length, sum));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    items.forEach((_, i) => ((ws[`A${5 + i}`] as { f?: string }).f = `B${5 + i}*E${5 + i}`));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Invoice");
    const read = XLSX.read(XLSX.write(wb, { type: "array", bookType: "xlsx" }), { type: "array" });
    return XLSX.utils.sheet_to_json<Cell[]>(read.Sheets[read.SheetNames[0]], { header: 1, defval: "", raw: true, blankrows: true });
  }
  const total = (d: { lineItems: { qty: number; unitPrice: number }[]; fees: { amount: number }[]; tax: number }) =>
    Math.round(d.lineItems.reduce((s, l) => s + l.qty * l.unitPrice * 100, 0) + d.fees.reduce((s, f) => s + f.amount * 100, 0) + d.tax * 100) / 100;

  it("ignores an INVOICE SUBTOTAL (15 LINE ITEMS) footer with a cached SUM", () => {
    const doc = parseTable(excelSaved(100, (_f, _l, sum) => [[sum, "", "INVOICE SUBTOTAL (15 LINE ITEMS)", ""], [sum, "", "INVOICE TOTAL", ""]]), "INVOICE", "xlsx").doc;
    expect(doc.lineItems).toHaveLength(15);
    expect(doc.fees).toEqual([]);
    expect(doc.lineItems.find((l) => l.sku === "FW-450")!.qty).toBe(100);
    expect(total(doc)).toBe(22560);
  });

  it.each([
    "Sub-Total", "sub total", "Merchandise Subtotal", "Grand Total", "TOTAL", "Balance Due", "Amount Due", "Order Summary", "Invoice Subtotal (all lines)",
  ])("skips a %s footer row with no SKU", (label) => {
    const doc = parseTable(excelSaved(120, (_f, _l, sum) => [[sum, "", label, ""]]), "INVOICE", "xlsx").doc;
    expect(doc.lineItems).toHaveLength(15);
    expect(total(doc)).toBe(23460);
  });

  it("skips a keyword label sitting in another column", () => {
    const doc = parseTable(excelSaved(120, (_f, _l, sum) => [[sum, "Subtotal", "", ""]]), "INVOICE", "xlsx").doc;
    expect(doc.lineItems).toHaveLength(15);
  });

  it("skips an unlabeled SKU-less row whose amount equals the preceding items", () => {
    const doc = parseTable(excelSaved(120, (_f, _l, sum) => [[sum, "", "15 line items", ""]]), "INVOICE", "xlsx").doc;
    expect(doc.lineItems).toHaveLength(15);
    expect(doc.warnings?.some((w) => /footer/i.test(w))).toBe(true);
  });

  it("still reads tax rows as tax, and real products named like totals", () => {
    const doc = parseTable(
      excelSaved(120, (_f, _l, sum) => [
        [12.5, 1, "Total Control Thread Locker", "TL-242", 12.5],
        [sum, "", "Subtotal", ""],
        [1935.45, "", "Sales Tax (8.25%)", ""],
        [sum + 12.5 + 1935.45, "", "Total incl. tax", ""],
      ]),
      "INVOICE",
      "xlsx",
    ).doc;
    expect(doc.lineItems).toHaveLength(16);
    expect(doc.lineItems.at(-1)!.sku).toBe("TL-242");
    expect(doc.tax).toBe(1935.45);
    expect(doc.taxRate).toBe(8.25);
  });
});
