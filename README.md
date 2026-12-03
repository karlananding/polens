# PO Lens

**B2B Purchase Order & Invoice Guard**: a portfolio demo of AP automation, deployed at `polens.gunukim.com`.

AI reads messy documents; deterministic TypeScript does every dollar of math.

## Features

- **2 one-click scenarios** (no upload, no API key):
  - **Hold for Review** (default): a $2/unit price hike, 4 boxes over-billed and an unapproved $45 fuel & freight surcharge. Findings shows `[PRICE]`, `[QTY]`, `[UNORDERED]` and `[AMT]` chips, the offending cells turn red, and a dispute email is drafted.
  - **Auto-Approved**: a clean 3-way match (PO = receiving = invoice), $0.00 variance, `ALL MATCHED · 0 DISCREPANCIES`.
- **Sample files** for the Hold for Review demo, generated and parsed entirely in the browser (no API key), in deliberately different layouts to show format normalization:
  - `Sample_PO_2026.csv`: ERP export, `Line_No, Item_SKU, Product_Description, Order_Qty, Unit_Cost, Line_Total`
  - `Sample_Vendor_Invoice.xlsx`: vendor packing slip, `Amount | Qty_Shipped | Item_Name | Part_Code | Price_Each`, header on row 5 under letterhead rows, with live formulas
- **Dual dropzones** for the PO and vendor invoice: `.csv` (PapaParse) and `.xlsx/.xls` (SheetJS) are parsed in the browser; `.pdf/.txt` go to `/api/parse-document` (Gemini 2.5 Flash + JSON Schema structured output).
- **Reconciliation engine** (`src/lib/reconcile.ts`): integer-cent math, fuzzy SKU/description matching, discrepancy types (`PRICE_VARIANCE`, `QTY_OVERBILLED`, `QTY_SHORT`, `AMOUNT_MISMATCH`, `UNORDERED_FEE`, `TAX_MISMATCH`), per-line field codes, and strict exact matching: any qty, price or amount difference (to the cent), unordered charge or missing PO line sets `HOLD FOR REVIEW`; only zero discrepancies is `AUTO-APPROVED`.
- **Outputs**: 3 KPI cards (status, net variance Invoice − PO, flagged vs matched), filterable line-item table, a vendor dispute email (copy), a reconciliation CSV download and Excel-ready TSV.

## Develop

```bash
npm install
cp .env.example .env.local   # optional: add GEMINI_API_KEY for PDF extraction
npm run dev
npm test                     # vitest: engine, parser, outputs
npm run build
```

## Deploy (Vercel)

1. Import the repo and set `GEMINI_API_KEY` (server-only) in Project → Settings → Environment Variables.
2. Add the domain `polens.gunukim.com`.
3. In production the API only accepts browser requests from `polens.gunukim.com` and `po-lens*.vercel.app` (extend with `ALLOWED_HOSTS`). It also applies per-IP limits (`RATE_LIMIT_PER_MINUTE`, default 5, and `RATE_LIMIT_PER_DAY`, default 40) and caps PDFs at 4 MB. Without a key, the route returns a friendly 503, and the scenarios and spreadsheet uploads keep working.

## Layout

```
src/lib/types.ts        LineItem, DocumentData, DiscrepancyResult …
src/lib/match.ts        SKU normalization, Levenshtein, token Dice, greedy pairing
src/lib/reconcile.ts    deterministic strict-match rules
src/lib/normalize.ts    header aliasing, fee/tax/summary row detection, AI JSON → DocumentData
src/lib/parse-file.ts   browser ingestion (CSV / XLSX / PDF→API)
src/lib/outputs.ts      sample CSVs, accounting export, dispute email
src/app/api/parse-document/route.ts   Gemini structured extraction, origin guard, rate limit
```

All sample data is fictional. Outputs need review by a qualified person before any payment is released.
