"use client";

import { ListChecks } from "lucide-react";
import { useState } from "react";
import { STATUS_LABELS, lineLabel } from "@/lib/outputs";
import { DISCREPANCY_LABELS } from "@/lib/reconcile";
import type { DiscrepancyResult, DiscrepancyType, LineStatus, ReconciledLine } from "@/lib/types";
import { cx, formatUsd, formatUnit, SectionTitle } from "./ui";

type Filter = "all" | "discrepancies" | "matched";

const STATUS_STYLE: Record<LineStatus, string> = {
  FLAGGED: "bg-rose-50 text-rose-700 ring-rose-200",
  WITHIN_TOLERANCE: "bg-amber-50 text-amber-800 ring-amber-200",
  MATCHED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  SHORT_BILLED: "bg-amber-50 text-amber-800 ring-amber-300",
  UNDER_BILLED: "bg-sky-50 text-sky-700 ring-sky-200",
  NOT_BILLED: "bg-slate-100 text-slate-600 ring-slate-200",
};

const ROW_TINT: Partial<Record<LineStatus, string>> = {
  FLAGGED: "bg-rose-50/50",
  SHORT_BILLED: "bg-amber-50/60",
  WITHIN_TOLERANCE: "bg-amber-50/40",
};

const TYPE_STYLE: Record<DiscrepancyType, string> = {
  PRICE_VARIANCE: "bg-violet-50 text-violet-700 ring-violet-200",
  QTY_OVERBILLED: "bg-orange-50 text-orange-700 ring-orange-200",
  QTY_SHORT: "bg-amber-50 text-amber-800 ring-amber-300",
  UNORDERED_FEE: "bg-rose-50 text-rose-700 ring-rose-200",
  TAX_MISMATCH: "bg-cyan-50 text-cyan-800 ring-cyan-200",
};

/** Only a line that agrees with the PO in every respect counts as matched. */
function isMatched(l: ReconciledLine) {
  return l.status === "MATCHED" && l.discrepancies.length === 0 && l.varianceCents === 0;
}
function hasIssue(l: ReconciledLine) {
  return !isMatched(l);
}

function Pill({ className, children, title }: { className: string; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", className)}>
      {children}
    </span>
  );
}

function MatchNote({ line }: { line: ReconciledLine }) {
  if (line.kind === "TAX") return <span className="text-slate-400">Sales tax</span>;
  if (line.matchType === "UNMATCHED_INVOICE") return <span className="text-rose-600">Not on PO</span>;
  if (line.matchType === "UNMATCHED_PO") return <span className="text-slate-500">PO only · not billed</span>;
  if (line.kind === "FEE") return <span className="text-slate-500">Approved fee</span>;
  if (line.matchType === "EXACT") return <span className="text-slate-500">SKU exact match</span>;
  if (line.matchScore >= 0.999) return <span className="text-indigo-600">SKU match · formatting differs</span>;
  return <span className="text-indigo-600">Fuzzy match · {Math.round(line.matchScore * 100)}%</span>;
}

function QtyCell({ line }: { line: ReconciledLine }) {
  if (line.kind !== "ITEM") return <span className="text-slate-300">—</span>;
  const delta = line.po && line.invoice ? line.invoice.qty - line.po.qty : 0;
  const over = line.discrepancies.some((d) => d.type === "QTY_OVERBILLED");
  return (
    <div className="leading-tight">
      <div>
        <span className="text-slate-500" title="PO qty">
          {line.po ? line.po.qty : "—"}
        </span>
        <span className="mx-1 text-slate-300">→</span>
        <span className={cx("font-medium", over || delta > 0 ? "text-rose-700" : delta < 0 ? "text-amber-700" : "text-slate-900")} title="Invoice qty">
          {line.invoice ? line.invoice.qty : "—"}
        </span>
        {delta !== 0 && (
          <span className={cx("ml-1.5 rounded px-1 py-px text-[10px] font-semibold", delta > 0 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800")}>
            {delta > 0 ? "+" : "−"}
            {Math.abs(delta)}
          </span>
        )}
      </div>
      {line.po?.receivedQty !== undefined && (
        <div className={cx("text-[11px]", line.po.receivedQty < line.po.qty ? "font-medium text-orange-700" : "text-slate-400")}>rcvd {line.po.receivedQty}</div>
      )}
    </div>
  );
}

function PriceCell({ line }: { line: ReconciledLine }) {
  if (line.kind !== "ITEM") return <span className="text-slate-300">—</span>;
  const up = line.discrepancies.some((d) => d.type === "PRICE_VARIANCE");
  return (
    <div className="leading-tight">
      <div className="text-slate-500">{line.po ? formatUnit(line.po.unitPrice) : "—"}</div>
      <div className={cx("font-medium", up ? "text-rose-700" : line.status === "UNDER_BILLED" ? "text-sky-700" : "text-slate-900")}>
        {line.invoice ? formatUnit(line.invoice.unitPrice) : "—"}
      </div>
    </div>
  );
}

export function LineTable({ result }: { result: DiscrepancyResult }) {
  const [filter, setFilter] = useState<Filter>("all");
  const counts = {
    all: result.lines.length,
    discrepancies: result.lines.filter(hasIssue).length,
    matched: result.lines.filter((l) => !hasIssue(l)).length,
  };
  const rows = result.lines.filter((l) => (filter === "all" ? true : filter === "discrepancies" ? hasIssue(l) : !hasIssue(l)));
  const tabs: { id: Filter; label: string }[] = [
    { id: "all", label: "All Items" },
    { id: "discrepancies", label: "Discrepancies Only" },
    { id: "matched", label: "Matched" },
  ];

  return (
    <section className="card p-0" aria-labelledby="lines-title">
      <div className="px-5 pt-5">
        <SectionTitle icon={<ListChecks className="size-4" />} title="Line-Item Comparison" hint="PO vs. invoice, paired by SKU + description similarity">
          <div role="tablist" aria-label="Filter line items" className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={filter === t.id}
                onClick={() => setFilter(t.id)}
                className={cx("rounded-md px-2.5 py-1.5 transition-colors", filter === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}
              >
                {t.label} <span className="ml-0.5 text-slate-400 num">{counts[t.id]}</span>
              </button>
            ))}
          </div>
        </SectionTitle>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-sm">
          <caption id="lines-title" className="sr-only">
            Line-item comparison between purchase order and invoice
          </caption>
          <thead>
            <tr className="border-y border-slate-200 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th scope="col" className="py-2.5 pl-5 pr-3">Status</th>
              <th scope="col" className="px-3 py-2.5">Item</th>
              <th scope="col" className="px-3 py-2.5">Qty PO → Inv</th>
              <th scope="col" className="px-3 py-2.5">Unit Price PO / Inv</th>
              <th scope="col" className="px-3 py-2.5 text-right">PO Amount</th>
              <th scope="col" className="px-3 py-2.5 text-right">Invoice Amount</th>
              <th scope="col" className="px-3 py-2.5 text-right">Variance</th>
              <th scope="col" className="py-2.5 pl-3 pr-5">Findings</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">
                  {filter === "discrepancies" ? "No discrepancies. Every line agrees with the PO." : "No lines in this view."}
                </td>
              </tr>
            )}
            {rows.map((l) => {
              const derivedTax = l.kind === "TAX" && !l.discrepancies.length && l.varianceCents !== 0;
              const sku = l.invoice?.sku || l.po?.sku;
              const skuDiffers = l.po?.sku && l.invoice?.sku && l.po.sku !== l.invoice.sku;
              return (
                <tr key={l.id} className={cx("border-b border-slate-100 align-top last:border-0", ROW_TINT[l.status])}>
                  <td className="py-3 pl-5 pr-3">
                    <Pill className={STATUS_STYLE[l.status]}>{derivedTax ? "Follows lines" : STATUS_LABELS[l.status]}</Pill>
                  </td>
                  <td className="max-w-[18rem] px-3 py-3">
                    <div className="font-medium text-slate-900">{lineLabel(l)}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px]">
                      {sku && (
                        <span className="font-mono text-slate-500">
                          {skuDiffers ? (
                            <>
                              {l.po!.sku} <span className="text-slate-300">≈</span> {l.invoice!.sku}
                            </>
                          ) : (
                            sku
                          )}
                        </span>
                      )}
                      <MatchNote line={l} />
                    </div>
                  </td>
                  <td className="px-3 py-3 num">
                    <QtyCell line={l} />
                  </td>
                  <td className="px-3 py-3 num">
                    <PriceCell line={l} />
                  </td>
                  <td className="px-3 py-3 text-right text-slate-600 num">{l.po ? formatUsd(l.po.totalCents) : <span className="text-slate-300">—</span>}</td>
                  <td className="px-3 py-3 text-right font-medium text-slate-900 num">{l.invoice ? formatUsd(l.invoice.totalCents) : <span className="text-slate-300">—</span>}</td>
                  <td className="px-3 py-3 text-right num">
                    {l.varianceCents === 0 ? (
                      <span className="text-slate-400">$0.00</span>
                    ) : (
                      <span className={cx("font-semibold", l.status === "FLAGGED" ? "text-rose-700" : l.status === "WITHIN_TOLERANCE" ? "text-amber-700" : "text-slate-700")}>
                        {formatUsd(l.varianceCents, { signed: true })}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pl-3 pr-5">
                    {l.discrepancies.length === 0 ? (
                      <span className="text-xs text-slate-400">
                        {derivedTax ? "Tax on over-billed lines; resolves with them" : l.status === "UNDER_BILLED" ? "Billed below PO price" : l.status === "NOT_BILLED" ? "Awaiting invoice" : "Agrees with PO"}
                      </span>
                    ) : (
                      <ul className="space-y-1.5">
                        {l.discrepancies.map((d) => (
                          <li key={d.type + d.detail} className="text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Pill className={TYPE_STYLE[d.type]}>{DISCREPANCY_LABELS[d.type]}</Pill>
                              <span className="font-semibold text-slate-800 num">{formatUsd(d.amountCents, { signed: true })}</span>
                              {d.informational ? (
                                <span className="text-[11px] font-medium text-amber-700">review · doesn&apos;t hold payment</span>
                              ) : (
                                d.withinTolerance && <span className="text-[11px] font-medium text-amber-700">within tolerance</span>
                              )}
                            </div>
                            <div className="mt-0.5 text-slate-500">{d.detail}</div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50/80 font-semibold">
              <td colSpan={4} className="py-3 pl-5 pr-3 text-xs uppercase tracking-wider text-slate-500">Document totals</td>
              <td className="px-3 py-3 text-right text-slate-700 num">{formatUsd(result.totals.poTotalCents)}</td>
              <td className="px-3 py-3 text-right text-slate-900 num">{formatUsd(result.totals.invoiceTotalCents)}</td>
              <td className={cx("px-3 py-3 text-right num", result.totals.netVarianceCents > 0 ? "text-rose-700" : "text-slate-500")}>
                {formatUsd(result.totals.netVarianceCents, { signed: true })}
              </td>
              <td className="py-3 pl-3 pr-5 text-xs font-normal text-slate-500">
                Supported by PO + receiving: <span className="font-semibold text-slate-800 num">{formatUsd(result.totals.supportedTotalCents)}</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
