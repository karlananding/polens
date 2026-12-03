"use client";

import { Calculator, FileSearch, GitCompareArrows, Scale, ShieldCheck, UserCheck } from "lucide-react";
import { Modal } from "./ui";

const STEPS = [
  {
    icon: FileSearch,
    title: "1. Ingest: AI reads, it doesn't calculate",
    body: "CSV and Excel files are parsed entirely in your browser (PapaParse, SheetJS). PDFs and plain text go to a server route that calls Gemini 2.5 Flash with a strict JSON Schema (Structured Outputs). The model only transcribes SKUs, descriptions, quantities, unit prices, fees and tax as printed.",
  },
  {
    icon: GitCompareArrows,
    title: "2. Normalize & match",
    body: "Column names like “Item #”, “Price Each” or “Ext. Amount” are mapped to one schema. Freight, fuel surcharges and tax rows are separated from merchandise. Invoice lines are paired to PO lines using normalized SKUs (DRV-IMP-20V ≈ DRV-IMP20V) blended with description token similarity, assigned one-to-one from most to least confident.",
  },
  {
    icon: Calculator,
    title: "3. Deterministic rules in integer cents",
    body: "A pure TypeScript engine (unit-tested) computes every total and variance. It never uses LLM math. It flags PRICE_VARIANCE (unit price above PO), QTY_OVERBILLED (billed above ordered or received: the 3-way match), UNORDERED_FEE (ghost lines, unapproved freight or surcharges) and TAX_MISMATCH (tax that doesn’t match the PO rate).",
  },
  {
    icon: Scale,
    title: "4. Tolerance & decision",
    body: "Each discrepancy is compared with your tolerance: a fixed dollar amount, or a percent of the PO line value (of the PO total for unordered charges). If any finding exceeds it, the invoice is set to HOLD FOR REVIEW; otherwise it is AUTO-APPROVED for payment. Moving the slider recalculates instantly.",
  },
  {
    icon: UserCheck,
    title: "5. Human-in-the-loop outputs",
    body: "PO Lens drafts the vendor dispute email and an ERP-ready export, but a person always releases payment. Parsing notes (for example, a printed line total that doesn’t equal qty × price) are shown on each document for review.",
  },
  {
    icon: ShieldCheck,
    title: "Data handling",
    body: "Spreadsheets never leave the browser. PDFs are sent to the Gemini API only for extraction and are not stored by PO Lens. The API route has an origin allowlist, size limits and per-IP rate limits. All demo scenarios run fully client-side with no API key.",
  },
];

export function HowItWorks({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="How PO Lens Works">
      <p className="text-sm text-slate-600">
        A hybrid architecture: <strong className="font-semibold text-slate-900">AI for reading messy documents</strong>,{" "}
        <strong className="font-semibold text-slate-900">deterministic code for every dollar</strong>. That keeps approvals auditable and repeatable.
      </p>
      <div className="mt-4 rounded-xl bg-slate-50 p-3 text-center font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">
        PDF / XLSX / CSV → <span className="text-indigo-700">Gemini JSON Schema</span> | <span className="text-indigo-700">browser parser</span> → normalize → match →{" "}
        <span className="text-indigo-700">rules engine (¢)</span> → tolerance → approve / hold → human review
      </div>
      <ol className="mt-5 space-y-4">
        {STEPS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
              <Icon className="size-4" aria-hidden />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
              <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </Modal>
  );
}
