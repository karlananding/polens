"use client";

import {
  AlertOctagon,
  ArrowLeft,
  BadgeCheck,
  Clock,
  Download,
  FileWarning,
  HelpCircle,
  PlayCircle,
  RotateCcw,
  ScanSearch,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { downloadText, toCsv } from "@/lib/csv";
import { documentToRows } from "@/lib/outputs";
import { isAiFile, parseDocumentFile } from "@/lib/parse-file";
import { DISCREPANCY_LABELS, reconcile } from "@/lib/reconcile";
import { DEFAULT_SCENARIO, getScenario, SCENARIOS, type ScenarioId } from "@/lib/scenarios";
import type { DiscrepancyType, DocumentData, DocumentKind, Tolerance, ToleranceMode } from "@/lib/types";
import { Dropzone, type DropState } from "./Dropzone";
import { HowItWorks } from "./HowItWorks";
import { LineTable } from "./LineTable";
import { AccountingExport, DisputeEmail } from "./Outputs";
import { cx, formatUsd } from "./ui";

const TOLERANCE_RANGE: Record<ToleranceMode, { max: number; step: number }> = {
  amount: { max: 25, step: 0.5 },
  percent: { max: 10, step: 0.5 },
};

const initial = getScenario(DEFAULT_SCENARIO);

export function PoLensApp() {
  const [scenarioId, setScenarioId] = useState<ScenarioId | null>(DEFAULT_SCENARIO);
  const [po, setPo] = useState<DocumentData | null>(initial.po);
  const [invoice, setInvoice] = useState<DocumentData | null>(initial.invoice);
  const [drop, setDrop] = useState<Record<DocumentKind, DropState>>({ PO: { busy: false, ai: false }, INVOICE: { busy: false, ai: false } });
  const [tolerance, setTolerance] = useState<Tolerance>({ mode: "amount", value: 0 });
  const [aiSeconds, setAiSeconds] = useState<number | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const closeHow = useCallback(() => setHowOpen(false), []);

  const result = useMemo(() => (po && invoice ? reconcile(po, invoice, tolerance) : null), [po, invoice, tolerance]);
  const busy = drop.PO.busy || drop.INVOICE.busy;

  const loadScenario = (id: ScenarioId) => {
    if (busy) return;
    const s = getScenario(id);
    setScenarioId(id);
    setPo(s.po);
    setInvoice(s.invoice);
    setAiSeconds(null);
    setDrop({ PO: { busy: false, ai: false }, INVOICE: { busy: false, ai: false } });
  };

  const handleFile = async (kind: DocumentKind, file: File) => {
    const ai = isAiFile(file);
    const startedAt = Date.now();
    setDrop((d) => ({ ...d, [kind]: { busy: true, ai, fileName: file.name, startedAt } }));
    try {
      const doc = await parseDocumentFile(file, kind);
      if (kind === "PO") setPo(doc);
      else setInvoice(doc);
      setScenarioId(null);
      if (ai) setAiSeconds((Date.now() - startedAt) / 1000);
      setDrop((d) => ({ ...d, [kind]: { busy: false, ai: false } }));
    } catch (err) {
      setDrop((d) => ({ ...d, [kind]: { busy: false, ai: false, error: err instanceof Error ? err.message : String(err) } }));
    }
  };

  const reset = () => {
    if (busy) return;
    setScenarioId(null);
    setPo(null);
    setInvoice(null);
    setAiSeconds(null);
    setTolerance({ mode: "amount", value: 0 });
    setDrop({ PO: { busy: false, ai: false }, INVOICE: { busy: false, ai: false } });
  };

  const sampleFor = getScenario(scenarioId ?? DEFAULT_SCENARIO);
  const downloadSample = (kind: DocumentKind) => {
    const doc = kind === "PO" ? sampleFor.po : sampleFor.invoice;
    downloadText(`sample_${kind === "PO" ? "po" : "invoice"}_${doc.documentNumber}.csv`, toCsv(documentToRows(doc)));
  };

  const range = TOLERANCE_RANGE[tolerance.mode];
  const toleranceLabel = tolerance.mode === "amount" ? `$${tolerance.value.toFixed(2)}` : `${tolerance.value.toFixed(1)}%`;

  return (
    <div className="flex min-h-screen flex-col">
      {/* Portfolio utility bar */}
      <nav aria-label="Portfolio" className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <a href="https://gunukim.com" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900">
            <ArrowLeft className="size-3.5" aria-hidden />
            Portfolio (gunukim.com)
          </a>
          <button
            type="button"
            onClick={() => setHowOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-900 hover:text-slate-900"
          >
            <HelpCircle className="size-3.5" aria-hidden />
            How It Works
          </button>
        </div>
      </nav>

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <ScanSearch className="size-5" aria-hidden />
            </span>
            <div className="leading-tight">
              <h1 className="text-base font-semibold tracking-tight">PO Lens</h1>
              <p className="text-xs text-slate-500">B2B Purchase Order &amp; Invoice Guard</p>
            </div>
          </div>
          {result && (
            <a href="#summary" className="hidden sm:block">
              <StatusBadge approved={result.status === "APPROVED_FOR_PAYMENT"} size="sm" />
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {/* Demo scenarios */}
        <section aria-labelledby="scenarios-title">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="scenarios-title" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <PlayCircle className="size-4 text-indigo-600" aria-hidden />
                One-click demo scenarios
              </h2>
              <p className="text-xs text-slate-500">Fictional U.S. B2B orders. No upload or API key needed. Results recalculate instantly.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary text-xs" onClick={() => downloadSample("PO")}>
                <Download className="size-3.5" aria-hidden />
                Download Sample PO (.csv)
              </button>
              <button type="button" className="btn-secondary text-xs" onClick={() => downloadSample("INVOICE")}>
                <Download className="size-3.5" aria-hidden />
                Download Sample Invoice (.csv)
              </button>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Demo scenario">
            {SCENARIOS.map((s) => {
              const active = scenarioId === s.id;
              const clean = s.id === "C";
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={busy}
                  onClick={() => loadScenario(s.id)}
                  className={cx(
                    "group rounded-2xl bg-white p-4 text-left shadow-sm ring-1 transition-all disabled:opacity-60",
                    active ? "ring-2 ring-indigo-600" : "ring-slate-200 hover:shadow-md hover:ring-indigo-300",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={cx("grid size-6 place-items-center rounded-md text-xs font-bold", active ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600")}>
                      {s.id}
                    </span>
                    <span
                      className={cx(
                        "rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
                        clean ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200",
                      )}
                    >
                      {s.expected}
                    </span>
                  </div>
                  <div className="mt-2.5 text-sm font-semibold text-slate-900">Scenario {s.id}: {s.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{s.tagline}</div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Uploads + tolerance */}
        <section aria-labelledby="docs-title" className="card">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="docs-title" className="text-sm font-semibold text-slate-900">
                Documents {scenarioId ? <span className="font-normal text-slate-500">· Scenario {scenarioId} loaded</span> : po || invoice ? <span className="font-normal text-slate-500">· Custom</span> : null}
              </h2>
              <p className="text-xs text-slate-500">Upload your own PO and vendor invoice to replace either side. CSV/XLSX stay in your browser.</p>
            </div>
            <button type="button" className="btn-ghost text-xs" onClick={reset} disabled={busy || (!po && !invoice)}>
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Dropzone kind="PO" doc={po} state={drop.PO} onFile={(f) => handleFile("PO", f)} />
            <Dropzone kind="INVOICE" doc={invoice} state={drop.INVOICE} onFile={(f) => handleFile("INVOICE", f)} />
          </div>

          <div className="mt-5 flex flex-col gap-4 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 lg:flex-row lg:items-center">
            <div className="flex items-center gap-2.5 lg:w-64">
              <SlidersHorizontal className="size-4 text-indigo-600" aria-hidden />
              <div>
                <label htmlFor="tolerance" className="block text-sm font-semibold text-slate-900">
                  Tolerance threshold
                </label>
                <p className="text-xs text-slate-500">Per discrepancy, before payment is held</p>
              </div>
            </div>
            <div className="inline-flex self-start rounded-lg bg-white p-0.5 text-xs font-medium ring-1 ring-slate-200 lg:self-auto" role="group" aria-label="Tolerance type">
              {(["amount", "percent"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={tolerance.mode === m}
                  onClick={() => setTolerance({ mode: m, value: Math.min(tolerance.value, TOLERANCE_RANGE[m].max) })}
                  className={cx("rounded-md px-3 py-1.5", tolerance.mode === m ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900")}
                >
                  {m === "amount" ? "$ Amount" : "% of PO"}
                </button>
              ))}
            </div>
            <div className="flex flex-1 items-center gap-3">
              <span className="text-xs text-slate-400 num">{tolerance.mode === "amount" ? "$0" : "0%"}</span>
              <input
                id="tolerance"
                type="range"
                min={0}
                max={range.max}
                step={range.step}
                value={tolerance.value}
                onChange={(e) => setTolerance({ ...tolerance, value: Number(e.target.value) })}
                className="po-range h-2 flex-1 cursor-pointer"
                aria-valuetext={toleranceLabel}
              />
              <span className="text-xs text-slate-400 num">{tolerance.mode === "amount" ? `$${range.max}` : `${range.max}%`}</span>
              <output htmlFor="tolerance" className="w-20 rounded-lg bg-white px-2 py-1 text-center text-sm font-semibold text-indigo-700 ring-1 ring-slate-200 num">
                {toleranceLabel}
              </output>
            </div>
          </div>
        </section>

        {result && po && invoice ? (
          <>
            <Kpis result={result} aiSeconds={aiSeconds} />
            <LineTable result={result} />
            <div className="grid gap-6 lg:grid-cols-5">
              <div className="lg:col-span-3">
                <DisputeEmail result={result} po={po} invoice={invoice} />
              </div>
              <div className="lg:col-span-2">
                <AccountingExport result={result} po={po} invoice={invoice} />
              </div>
            </div>
          </>
        ) : (
          <section className="card flex flex-col items-center py-14 text-center">
            <FileWarning className="size-8 text-slate-300" aria-hidden />
            <h2 className="mt-3 text-sm font-semibold text-slate-900">{po || invoice ? `Add the ${po ? "vendor invoice" : "purchase order"} to reconcile` : "Load a scenario or upload both documents"}</h2>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Pick a demo scenario above, or download the sample CSVs and drop them into the PO and invoice slots to test the real upload path.
            </p>
          </section>
        )}
      </main>

      <footer className="mt-auto border-t border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-6 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div className="flex flex-col gap-1">
            <p className="text-sm text-slate-600">© 2026 PO Lens by Gunu Kim. Original UI, workflow architecture, and code are proprietary.</p>
            <p className="max-w-3xl text-xs text-slate-400">
              Portfolio demonstration. All sample companies, documents and amounts are fictional. Outputs are decision support only and require review by a qualified
              accounting professional before any payment is released or withheld (human-in-the-loop governance).
            </p>
          </div>
          <a href="https://gunukim.com" className="shrink-0 self-start text-sm text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900">
            gunukim.com
          </a>
        </div>
      </footer>

      <HowItWorks open={howOpen} onClose={closeHow} />
    </div>
  );
}

function StatusBadge({ approved, size = "lg" }: { approved: boolean; size?: "sm" | "lg" }) {
  const Icon = approved ? BadgeCheck : AlertOctagon;
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full font-semibold uppercase tracking-wide ring-1 ring-inset",
        approved ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200",
        size === "lg" ? "px-3 py-1.5 text-xs" : "px-2.5 py-1 text-[11px]",
      )}
    >
      <Icon className={size === "lg" ? "size-4" : "size-3.5"} aria-hidden />
      {approved ? "Approved for payment" : "Hold for review"}
    </span>
  );
}

function Kpis({ result, aiSeconds }: { result: ReturnType<typeof reconcile>; aiSeconds: number | null }) {
  const approved = result.status === "APPROVED_FOR_PAYMENT";
  const t = result.totals;
  const reviewLines = result.lines.length;
  const manualMinutes = Math.max(5, Math.round(3 + reviewLines * 1.5));
  const autoSeconds = aiSeconds !== null ? Math.max(1, Math.ceil(aiSeconds)) : 4;
  const typeCounts = (Object.keys(result.countsByType) as DiscrepancyType[]).filter((k) => result.countsByType[k] > 0);
  const withinOnly = result.discrepancyLineCount - result.flaggedLineCount;

  return (
    <section id="summary" aria-label="Executive summary" className="grid scroll-mt-24 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className={cx("card relative overflow-hidden", approved ? "ring-emerald-200" : "ring-rose-200")}>
        <div className={cx("absolute inset-x-0 top-0 h-1", approved ? "bg-emerald-500" : "bg-rose-500")} />
        <div className="text-xs font-medium text-slate-500">Reconciliation status</div>
        <div className="mt-2.5">
          <StatusBadge approved={approved} />
        </div>
        <p className="mt-2.5 text-xs text-slate-500">
          {approved
            ? withinOnly > 0
              ? `${withinOnly} minor variance${withinOnly === 1 ? "" : "s"} within ${formatTol(result)} tolerance`
              : "PO, receiving and invoice agree"
            : `${formatUsd(t.heldCents)} exceeds the ${formatTol(result)} tolerance`}
        </p>
      </div>

      <div className="card">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          Total variance
          <TrendingUp className="size-4 text-slate-400" aria-hidden />
        </div>
        <div className={cx("mt-2 text-2xl font-semibold tracking-tight num", t.netVarianceCents > 0 ? "text-rose-700" : "text-slate-900")}>
          {formatUsd(t.netVarianceCents, { signed: true })}
        </div>
        <p className="mt-1 text-xs text-slate-500 num">
          Billed {formatUsd(t.invoiceTotalCents)} vs. supported {formatUsd(t.supportedTotalCents)}
        </p>
      </div>

      <div className="card">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          Flagged line items
          <AlertOctagon className="size-4 text-slate-400" aria-hidden />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className={cx("text-2xl font-semibold tracking-tight num", result.flaggedLineCount ? "text-rose-700" : "text-slate-900")}>{result.flaggedLineCount}</span>
          <span className="text-xs text-slate-500">of {result.lines.length} lines</span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {typeCounts.length === 0 ? (
            <span className="text-xs text-slate-500">No discrepancies found</span>
          ) : (
            typeCounts.map((k) => (
              <span key={k} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {DISCREPANCY_LABELS[k]} · {result.countsByType[k]}
              </span>
            ))
          )}
        </div>
      </div>

      <div className="card">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          Est. manual review time saved
          <Clock className="size-4 text-slate-400" aria-hidden />
        </div>
        <div className="mt-2 flex items-baseline gap-2 text-2xl font-semibold tracking-tight num">
          <span className="text-slate-400 line-through decoration-2">~{manualMinutes} mins</span>
          <span className="text-indigo-700">→ {autoSeconds} secs</span>
        </div>
        <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
          <Sparkles className="size-3.5 text-indigo-500" aria-hidden />
          {aiSeconds !== null ? "Measured, incl. AI PDF extraction" : `Assumes ~1.5 min per line across ${reviewLines} lines`}
        </p>
      </div>
    </section>
  );
}

function formatTol(result: ReturnType<typeof reconcile>) {
  const t = result.tolerance;
  return t.mode === "amount" ? `$${t.value.toFixed(2)}` : `${t.value.toFixed(1)}%`;
}
