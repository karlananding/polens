# PO Lens

**B2B Purchase Order & Invoice Guard**: a portfolio demo of AP automation, deployed at `polens.gunukim.com`.

AI reads messy documents; deterministic TypeScript does every dollar of math.

## Features

- **3 one-click scenarios** (no upload, no API key): hidden fuel surcharge + $2 unit price creep, partial shipment over-billing (100 ordered / 80 received / 100 billed), and a clean 3-way match.
- **Dual dropzones** for the PO and vendor invoice: `.csv` (PapaParse) and `.xlsx/.xls` (SheetJS) are parsed in the browser; `.pdf/.txt` go to `/api/parse-document` (Gemini 2.5 Flash + JSON Schema structured output).
- **Reconciliation engine** (`src/lib/reconcile.ts`): integer-cent math, fuzzy SKU/description matching, four discrepancy types (`PRICE_VARIANCE`, `QTY_OVERBILLED`, `UNORDERED_FEE`, `TAX_MISMATCH`), and a $ or % tolerance that switches between `APPROVED FOR PAYMENT` and `HOLD FOR REVIEW` in real time.
- **Outputs**: KPI cards, filterable line-item table, a vendor dispute email (copy), a reconciliation CSV download and Excel-ready TSV.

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
src/lib/reconcile.ts    deterministic rules + tolerance
src/lib/normalize.ts    header aliasing, fee/tax/summary row detection, AI JSON → DocumentData
src/lib/parse-file.ts   browser ingestion (CSV / XLSX / PDF→API)
src/lib/outputs.ts      sample CSVs, accounting export, dispute email
src/app/api/parse-document/route.ts   Gemini structured extraction, origin guard, rate limit
```

All sample data is fictional. Outputs need review by a qualified person before any payment is released.
