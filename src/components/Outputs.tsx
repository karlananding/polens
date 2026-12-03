"use client";

import { CheckCircle2, Download, Mail, Sheet } from "lucide-react";
import { downloadText, toCsv, toTsv } from "@/lib/csv";
import { disputeEmail, resultToRows } from "@/lib/outputs";
import type { DiscrepancyResult, DocumentData } from "@/lib/types";
import { CopyButton, SectionTitle, formatUsd } from "./ui";

export function DisputeEmail({ result, po, invoice }: { result: DiscrepancyResult; po: DocumentData; invoice: DocumentData }) {
  const email = disputeEmail(result, po, invoice);
  return (
    <section className="card flex flex-col" aria-labelledby="email-title">
      <SectionTitle icon={<Mail className="size-4" />} title="Vendor Dispute Email" hint="Auto-drafted from every flagged finding">
        {email && <CopyButton primary label="Copy Email" getText={() => `Subject: ${email.subject}\n\n${email.body}`} />}
      </SectionTitle>
      <h3 id="email-title" className="sr-only">
        Vendor dispute email draft
      </h3>
      {email ? (
        <div className="flex flex-1 flex-col overflow-hidden rounded-xl ring-1 ring-slate-200">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <span className="font-medium text-slate-500">Subject: </span>
            <span className="font-medium text-slate-900">{email.subject}</span>
          </div>
          <pre className="max-h-[26rem] min-h-64 flex-1 overflow-auto whitespace-pre-wrap px-4 py-3 font-sans text-[13px] leading-relaxed text-slate-700">{email.body}</pre>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-emerald-50/60 px-6 py-10 text-center ring-1 ring-emerald-100">
          <CheckCircle2 className="size-8 text-emerald-600" aria-hidden />
          <p className="mt-2 text-sm font-semibold text-emerald-900">No dispute needed</p>
          <p className="mt-1 max-w-sm text-xs text-emerald-800">
            Every line matches the PO exactly. Route the invoice for payment approval under standard terms.
          </p>
        </div>
      )}
    </section>
  );
}

export function AccountingExport({ result, po, invoice }: { result: DiscrepancyResult; po: DocumentData; invoice: DocumentData }) {
  const rows = () => resultToRows(result, po, invoice);
  const fileBase = `po-lens_${(po.documentNumber || "PO").replace(/[^\w-]+/g, "")}_${(invoice.documentNumber || "INV").replace(/[^\w-]+/g, "")}`;
  const t = result.totals;
  return (
    <section className="card" aria-labelledby="export-title">
      <SectionTitle icon={<Sheet className="size-4" />} title="Accounting Export" hint="For ERP import, AP batch review or a variance log" />
      <h3 id="export-title" className="sr-only">
        Accounting export
      </h3>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        {[
          ["Invoice as billed", formatUsd(t.invoiceTotalCents)],
          ["Supported by PO", formatUsd(t.supportedTotalCents)],
          ["Overbilling exposure", formatUsd(t.exposureCents)],
          ["Net variance (Inv − PO)", formatUsd(t.invoiceTotalCents - t.poTotalCents, { signed: true })],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-slate-50 px-3 py-2">
            <dt className="text-slate-500">{k}</dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-900 num">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => downloadText(`${fileBase}.csv`, toCsv(rows()))}>
          <Download className="size-4" aria-hidden />
          Download Reconciliation CSV
        </button>
        <CopyButton label="Copy Excel-Ready TSV" getText={() => toTsv(rows())} />
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
        One row per line with PO vs. invoice qty, price, amount, variance, discrepancy codes and a summary block. TSV pastes straight into Excel or Google Sheets.
      </p>
    </section>
  );
}
