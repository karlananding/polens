"use client";

import { CheckCircle2, ListChecks, ScanLine } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { STATUS_LABELS, lineLabel } from "@/lib/outputs";
import { DISCREPANCY_LABELS, formatCents } from "@/lib/reconcile";
import type { DiscrepancyResult, FieldFlag, LineStatus, ReconciledLine } from "@/lib/types";
import { cx, formatUnit, formatUsd, SectionTitle } from "./ui";

type Filter = "all" | "discrepancies" | "matched";

const STATUS_STYLE: Record<LineStatus, string> = {
  FLAGGED: "bg-red-50 text-red-700 ring-red-200",
  WITHIN_TOLERANCE: "bg-amber-50 text-amber-800 ring-amber-200",
  MATCHED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  SHORT_BILLED: "bg-amber-50 text-amber-800 ring-amber-300",
  UNDER_BILLED: "bg-sky-50 text-sky-700 ring-sky-200",
  NOT_BILLED: "bg-slate-100 text-slate-600 ring-slate-200",
};

export const FIELD_STYLE: Record<FieldFlag, string> = {
  QTY: "bg-red-600 text-white",
  PRICE: "bg-red-600 text-white",
  AMT: "bg-red-600 text-white",
  UNORDERED: "bg-rose-900 text-white",
  MISSING: "bg-slate-600 text-white",
};

export const FIELD_TITLE: Record<FieldFlag, string> = {
  QTY: "Quantity differs from PO (or exceeds received)",
  PRICE: "Unit price differs from PO by more than $0.001",
  AMT: "Line amount off beyond tolerance, or printed amount ≠ qty × price",
  UNORDERED: "Invoice line or fee not on the PO",
  MISSING: "PO line missing from the invoice",
};

/** Bold red text on a soft red cell for any triggered field. */
const HOT = "bg-red-50 font-bold text-red-600";

/** Only a line with no field codes, no discrepancies and no variance counts as matched. */
export function isMatched(l: ReconciledLine) {
  return l.status === "MATCHED" && l.fields.length === 0 && l.discrepancies.length === 0 && l.varianceCents === 0;
}

/** Row identifier used by the Findings chips: SKU, fee code, or a slug of the label. */
export function rowCode(l: ReconciledLine) {
  if (l.kind === "TAX") return "SALES-TAX";
  const sku = l.invoice?.sku || l.po?.sku;
  if (sku) return sku;
  return lineLabel(l)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28);
}

function signedQty(n: number) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
}

function signedUnit(n: number) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatUnit(Math.abs(n))}`;
}

const Dash = () => <span className="text-slate-300">—</span>;

function Cell({ hot, right = true, children, sub }: { hot?: boolean; right?: boolean; children: ReactNode; sub?: ReactNode }) {
  return (
    <td className={cx("px-2.5 py-2.5 num", right && "text-right", hot ? HOT : "text-slate-700")}>
      <div>{children}</div>
      {sub && <div className={cx("text-[10.5px] leading-tight", hot ? "font-semibold text-red-500" : "font-normal text-slate-400")}>{sub}</div>}
    </td>
  );
}

// ---------------------------------------------------------------------------
// Findings: one compact chip per discrepant row
// ---------------------------------------------------------------------------
function Findings({ result, onJump }: { result: DiscrepancyResult; onJump: (id: string) => void }) {
  const rows = result.lines.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => l.fields.length > 0);
  return (
    <div className="border-b border-slate-200 px-5 pb-4">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        <ScanLine className="size-3.5 text-indigo-600" aria-hidden />
        Findings
      </div>
      {rows.length === 0 ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold tracking-wide text-emerald-700 ring-1 ring-emerald-200">
          <CheckCircle2 className="size-3.5" aria-hidden />
          ALL MATCHED · 0 DISCREPANCIES
        </span>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label="Rows with discrepancies">
          {rows.map(({ l, n }) => (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => onJump(l.id)}
                title={l.discrepancies.map((d) => `${DISCREPANCY_LABELS[d.type]}: ${d.detail} (${formatCents(d.amountCents)})`).join("\n") || undefined}
                className={cx(
                  "inline-flex items-center gap-1.5 rounded-lg bg-white py-1 pl-2 pr-1 text-xs ring-1 transition hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500",
                  l.status === "FLAGGED" ? "ring-red-300 hover:ring-red-500" : "ring-amber-300 hover:ring-amber-500",
                )}
              >
                <span className="font-semibold text-slate-800 num">Row #{n}</span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-600">{rowCode(l)}</span>
                <span className="ml-0.5 flex gap-1">
                  {l.fields.map((f) => (
                    <span key={f} title={FIELD_TITLE[f]} className={cx("rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide", FIELD_STYLE[f])}>
                      {f}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Excel-style comparison table
// ---------------------------------------------------------------------------
export function LineTable({ result }: { result: DiscrepancyResult }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [flash, setFlash] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const numbered = result.lines.map((l, i) => ({ l, n: i + 1 }));
  const counts = {
    all: numbered.length,
    discrepancies: numbered.filter(({ l }) => !isMatched(l)).length,
    matched: numbered.filter(({ l }) => isMatched(l)).length,
  };
  const rows = numbered.filter(({ l }) => (filter === "all" ? true : filter === "discrepancies" ? !isMatched(l) : isMatched(l)));
  const tabs: { id: Filter; label: string }[] = [
    { id: "all", label: "All Items" },
    { id: "discrepancies", label: "Discrepancies Only" },
    { id: "matched", label: "Matched" },
  ];

  const jump = (id: string) => {
    const go = () => {
      const el = document.getElementById(`row-${id}`);
      if (!el) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      setFlash(id);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setFlash(null), 1800);
    };
    if (filter === "matched") {
      setFilter("all");
      requestAnimationFrame(() => requestAnimationFrame(go));
    } else go();
  };

  const th = "px-2.5 py-2.5 text-right";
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

      <Findings result={result} onJump={jump} />

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1120px] border-collapse text-[13px]">
          <caption id="lines-title" className="sr-only">
            Line-item comparison between purchase order and invoice
          </caption>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
              <th scope="col" className="py-2.5 pl-5 pr-2 text-left">#</th>
              <th scope="col" className="px-2.5 py-2.5 text-left">SKU</th>
              <th scope="col" className="px-2.5 py-2.5 text-left">Description</th>
              <th scope="col" className={cx(th, "border-l border-slate-200")}>PO Qty</th>
              <th scope="col" className={th}>Inv Qty</th>
              <th scope="col" className={th}>Qty Diff</th>
              <th scope="col" className={cx(th, "border-l border-slate-200")}>PO Price</th>
              <th scope="col" className={th}>Inv Price</th>
              <th scope="col" className={th}>Price Diff</th>
              <th scope="col" className={cx(th, "border-l border-slate-200")}>PO Amt</th>
              <th scope="col" className={th}>Inv Amt</th>
              <th scope="col" className={th}>Amt Diff</th>
              <th scope="col" className="border-l border-slate-200 py-2.5 pl-2.5 pr-5 text-left">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={13} className="px-5 py-10 text-center text-sm text-slate-500">
                  {filter === "discrepancies" ? "No discrepancies." : "No lines in this view."}
                </td>
              </tr>
            )}
            {rows.map(({ l, n }) => {
              const f = new Set(l.fields);
              const item = l.kind === "ITEM";
              const d = l.diffs;
              const derivedTax = l.kind === "TAX" && !l.discrepancies.length && l.varianceCents !== 0;
              const skuDiffers = l.po?.sku && l.invoice?.sku && l.po.sku !== l.invoice.sku;
              return (
                <tr
                  key={l.id}
                  id={`row-${l.id}`}
                  className={cx(
                    "scroll-mt-32 border-b border-slate-100 align-top transition-[background-color,box-shadow] duration-500 last:border-0",
                    flash === l.id ? "bg-red-100/70 shadow-[inset_3px_0_0_var(--color-red-500)]" : l.fields.length ? "bg-red-50/20" : "",
                  )}
                >
                  <td className="py-2.5 pl-5 pr-2 text-slate-400 num">{n}</td>
                  <td className="px-2.5 py-2.5 font-mono text-[11.5px] text-slate-600">
                    {l.kind === "TAX" ? (
                      <Dash />
                    ) : skuDiffers ? (
                      <span title={`PO ${l.po!.sku} ≈ invoice ${l.invoice!.sku}`}>
                        {l.invoice!.sku}
                        <div className="text-[10px] text-slate-400">PO {l.po!.sku}</div>
                      </span>
                    ) : (
                      rowCode(l)
                    )}
                  </td>
                  <td className="max-w-[16rem] px-2.5 py-2.5 text-slate-900">
                    <div className="font-medium">{lineLabel(l)}</div>
                    {f.has("UNORDERED") && <div className="text-[10.5px] font-semibold uppercase tracking-wide text-rose-700">Not on PO</div>}
                    {f.has("MISSING") && <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Not invoiced</div>}
                  </td>

                  {/* Quantity */}
                  <td className="border-l border-slate-100 px-2.5 py-2.5 text-right text-slate-700 num">
                    {item && l.po ? l.po.qty : <Dash />}
                    {item && l.po?.receivedQty !== undefined && (
                      <div className={cx("text-[10.5px]", l.po.receivedQty < l.po.qty ? "font-semibold text-orange-600" : "text-slate-400")}>rcvd {l.po.receivedQty}</div>
                    )}
                  </td>
                  <Cell hot={f.has("QTY")}>{item && l.invoice ? l.invoice.qty : <Dash />}</Cell>
                  <Cell hot={f.has("QTY")} sub={d.qtyVsReceived !== undefined ? `${signedQty(d.qtyVsReceived)} vs rcvd` : undefined}>
                    {d.qty !== undefined ? d.qty === 0 ? <span className="text-slate-300">0</span> : signedQty(d.qty) : <Dash />}
                  </Cell>

                  {/* Unit price */}
                  <td className="border-l border-slate-100 px-2.5 py-2.5 text-right text-slate-700 num">{item && l.po ? formatUnit(l.po.unitPrice) : <Dash />}</td>
                  <Cell hot={f.has("PRICE")}>{item && l.invoice ? formatUnit(l.invoice.unitPrice) : <Dash />}</Cell>
                  <Cell hot={f.has("PRICE")}>
                    {d.price !== undefined ? Math.abs(d.price) <= 0.001 ? <span className="text-slate-300">$0.00</span> : signedUnit(d.price) : <Dash />}
                  </Cell>

                  {/* Amount */}
                  <td className="border-l border-slate-100 px-2.5 py-2.5 text-right text-slate-700 num">{l.po ? formatUsd(l.po.totalCents) : <Dash />}</td>
                  {/* A printed amount that disagrees with qty × price is shown as typed, with the math underneath. */}
                  <Cell hot={f.has("AMT")} sub={d.statedVsComputedCents ? `qty × price ${formatUsd(l.invoice!.totalCents)}` : undefined}>
                    {l.invoice ? formatUsd(d.statedVsComputedCents ? l.invoice.statedTotalCents! : l.invoice.totalCents) : <Dash />}
                  </Cell>
                  <Cell
                    hot={f.has("AMT")}
                    sub={
                      d.statedVsComputedCents
                        ? "printed ≠ qty × price"
                        : d.varianceVsAmountCents
                          ? `${formatUsd(d.varianceVsAmountCents, { signed: true })} vs supported`
                          : undefined
                    }
                  >
                    {d.statedVsComputedCents && l.po ? (
                      formatUsd(l.invoice!.statedTotalCents! - l.po.totalCents, { signed: true })
                    ) : d.amountCents !== undefined ? (
                      d.amountCents === 0 ? (
                        <span className="text-slate-300">$0.00</span>
                      ) : (
                        formatUsd(d.amountCents, { signed: true })
                      )
                    ) : l.kind === "TAX" && l.po && l.invoice ? (
                      formatUsd(l.invoice.totalCents - l.po.totalCents, { signed: true })
                    ) : (
                      <Dash />
                    )}
                  </Cell>

                  <td className="border-l border-slate-100 py-2.5 pl-2.5 pr-5">
                    <span
                      title={l.discrepancies.map((x) => `${DISCREPANCY_LABELS[x.type]}: ${x.detail}`).join("\n") || undefined}
                      className={cx("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", STATUS_STYLE[l.status])}
                    >
                      {derivedTax ? "Follows lines" : STATUS_LABELS[l.status]}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
              <td colSpan={9} className="py-2.5 pl-5 pr-2.5 text-[10.5px] uppercase tracking-wider text-slate-500">
                Totals · supported by PO + receiving <span className="ml-1 text-slate-800 num">{formatUsd(result.totals.supportedTotalCents)}</span>
              </td>
              <td className="border-l border-slate-200 px-2.5 py-2.5 text-right text-slate-700 num">{formatUsd(result.totals.poTotalCents)}</td>
              <td className="px-2.5 py-2.5 text-right text-slate-900 num">{formatUsd(result.totals.invoiceTotalCents)}</td>
              <td className={cx("px-2.5 py-2.5 text-right num", result.totals.invoiceTotalCents !== result.totals.poTotalCents ? "text-red-600" : "text-slate-400")}>
                {formatUsd(result.totals.invoiceTotalCents - result.totals.poTotalCents, { signed: true })}
              </td>
              <td className="border-l border-slate-200 py-2.5 pl-2.5 pr-5" />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
