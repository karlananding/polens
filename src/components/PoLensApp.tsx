"use client";

import {
  AlertOctagon,
  ArrowLeft,
  BadgeCheck,
  ChevronRight,
  Download,
  FileSearch,
  FileWarning,
  FolderOpen,
  Mail,
  Upload,
  HelpCircle,
  ListChecks,
  PlayCircle,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Zap,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { isAiFile, parseDocumentFile } from "@/lib/parse-file";
import { reconcile } from "@/lib/reconcile";
import { DEFAULT_SCENARIO, getScenario, SCENARIOS, type ScenarioId } from "@/lib/scenarios";
import type { DocumentData, DocumentKind } from "@/lib/types";
import { Dropzone, type DropState } from "./Dropzone";
import { AutomationRoadmap } from "./AutomationRoadmap";
import { HowItWorks } from "./HowItWorks";
import { LineTable } from "./LineTable";
import { SampleFiles } from "./SampleFiles";
import { AccountingExport, DisputeEmail } from "./Outputs";
import { TermsOfService } from "./TermsOfService";
import { BrandMark, cx, formatUsd, SectionTitle } from "./ui";

const WORKFLOW = [
  { icon: Upload, label: "Upload PO & Invoice", codes: [".csv", ".xlsx"] },
  { icon: FileSearch, label: "Auto-Audit Line Items", codes: ["QTY", "PRICE", "AMT"] },
  { icon: Mail, label: "Instant Approval or Vendor Dispute Email", codes: [] },
] as const;

/** At-a-glance value proposition: the three stages of the tool, in order. */
function WorkflowSummary() {
  return (
    <section aria-label="How PO Lens works" className="rounded-2xl bg-white px-4 py-4 shadow-sm ring-1 ring-slate-200 sm:px-5">
      <ol className="flex flex-col gap-2 md:flex-row md:items-center md:gap-0">
        {WORKFLOW.map(({ icon: Icon, label, codes }, i) => (
          <li key={label} className="flex items-center md:flex-1">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-emerald-50 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                {i + 1}
              </span>
              <Icon className="size-4 shrink-0 text-slate-400" aria-hidden />
              <span className="min-w-0 text-sm font-semibold leading-snug text-slate-900">
                {label}
                {codes.length > 0 && (
                  <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">
                    {codes.map((c) => (
                      <code key={c} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
                        {c}
                      </code>
                    ))}
                  </span>
                )}
              </span>
            </div>
            {i < WORKFLOW.length - 1 && <ChevronRight className="mx-3 hidden size-4 shrink-0 text-slate-300 md:block" aria-hidden />}
          </li>
        ))}
      </ol>
      <p className="mt-3 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500 sm:text-sm">
        Upload your Purchase Order and Vendor Invoice to automatically reconcile quantities, unit prices, and totals—flagging discrepancies or
        preparing a ready-to-send vendor email in seconds.
      </p>
    </section>
  );
}

const initial = getScenario(DEFAULT_SCENARIO);

export function PoLensApp() {
  const [scenarioId, setScenarioId] = useState<ScenarioId | null>(DEFAULT_SCENARIO);
  const [po, setPo] = useState<DocumentData | null>(initial.po);
  const [invoice, setInvoice] = useState<DocumentData | null>(initial.invoice);
  const [drop, setDrop] = useState<Record<DocumentKind, DropState>>({ PO: { busy: false, ai: false }, INVOICE: { busy: false, ai: false } });
  const [howOpen, setHowOpen] = useState(false);
  const closeHow = useCallback(() => setHowOpen(false), []);
  const [termsOpen, setTermsOpen] = useState(false);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const closeRoadmap = useCallback(() => setRoadmapOpen(false), []);
  const closeTerms = useCallback(() => setTermsOpen(false), []);

  const result = useMemo(() => (po && invoice ? reconcile(po, invoice) : null), [po, invoice]);
  const busy = drop.PO.busy || drop.INVOICE.busy;

  const loadScenario = (id: ScenarioId) => {
    if (busy) return;
    const s = getScenario(id);
    setScenarioId(id);
    setPo(s.po);
    setInvoice(s.invoice);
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
    setDrop({ PO: { busy: false, ai: false }, INVOICE: { busy: false, ai: false } });
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Portfolio utility bar */}
      <nav aria-label="Portfolio" className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <a href="https://gunukim.com" className="-my-1.5 inline-flex shrink-0 items-center gap-1.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900">
            <ArrowLeft className="size-3.5" aria-hidden />
            gunukim.com
          </a>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setRoadmapOpen(true)} aria-label="Automation Roadmap" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 px-2.5 py-1.5 text-xs sm:px-3 font-medium text-slate-600 transition-colors hover:border-slate-900 hover:text-slate-900">
              <Zap className="size-3.5" aria-hidden />
              <span className="sm:hidden">Roadmap</span>
              <span className="hidden sm:inline">Automation Roadmap</span>
            </button>
            <button type="button" onClick={() => setHowOpen(true)} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 px-2.5 py-1.5 text-xs sm:px-3 font-medium text-slate-600 transition-colors hover:border-slate-900 hover:text-slate-900">
              <HelpCircle className="size-3.5" aria-hidden />
              How It Works
            </button>
          </div>
        </div>
      </nav>

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-9 shrink-0 drop-shadow-sm" />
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
        <WorkflowSummary />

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
            <a href="#docs-title" className="btn-secondary text-xs">
              <Download className="size-3.5" aria-hidden />
              Sample files: CSV · XLSX
            </a>
          </div>
          <div className="grid gap-3 md:grid-cols-2" role="radiogroup" aria-label="Demo scenario">
            {SCENARIOS.map((s) => {
              const active = scenarioId === s.id;
              const clean = s.id === "approved";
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
                    <span
                      className={cx(
                        "grid size-7 place-items-center rounded-md ring-1 ring-inset",
                        clean ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200",
                      )}
                    >
                      {clean ? <ShieldCheck className="size-4" aria-hidden /> : <ShieldAlert className="size-4" aria-hidden />}
                    </span>
                    <span className="truncate text-[11px] text-slate-400">{s.po.vendor}</span>
                  </div>
                  <div className="mt-2.5 text-sm font-semibold text-slate-900">{s.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{s.tagline}</div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Uploads */}
        <section aria-labelledby="docs-title" className="card">
          <SectionTitle
            id="docs-title"
            icon={<FolderOpen aria-hidden />}
            title="Documents"
            hint="Upload your own PO and vendor invoice to replace either side. CSV/XLSX stay in your browser."
            badge={
              scenarioId || po || invoice ? (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200">
                  {scenarioId ? `${SCENARIOS.find((s) => s.id === scenarioId)?.title} demo loaded` : "Custom"}
                </span>
              ) : null
            }
          >
            <button type="button" className="btn-ghost text-xs" onClick={reset} disabled={busy || (!po && !invoice)}>
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </button>
          </SectionTitle>
          <SampleFiles />
          <div className="grid gap-4 md:grid-cols-2">
            <Dropzone kind="PO" doc={po} state={drop.PO} onFile={(f) => handleFile("PO", f)} />
            <Dropzone kind="INVOICE" doc={invoice} state={drop.INVOICE} onFile={(f) => handleFile("INVOICE", f)} />
          </div>

        </section>

        {result && po && invoice ? (
          <>
            <Kpis result={result} />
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
              Pick a demo scenario above, or download the sample CSV and XLSX and drop them into the PO and invoice slots to test the real upload path.
            </p>
          </section>
        )}
      </main>

      <footer className="mt-auto border-t border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-6 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div className="flex flex-col gap-1">
            <p className="text-sm text-slate-600">© 2026 Gunu Kim. All rights reserved.</p>
            <p className="max-w-3xl text-xs leading-relaxed text-slate-400">
              PO Lens is an independent portfolio demonstration built by Gunu Kim to showcase operational workflow design. It is not a substitute for
              certified accounting, ERP or audit systems, and comes with no warranty or liability for financial decisions. All sample data is fictional.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTermsOpen(true)}
            className="-my-1.5 shrink-0 self-start py-1.5 text-sm text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
          >
            Terms of Service
          </button>
        </div>
      </footer>

      <AutomationRoadmap open={roadmapOpen} onClose={closeRoadmap} />
      <HowItWorks open={howOpen} onClose={closeHow} />
      <TermsOfService open={termsOpen} onClose={closeTerms} />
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
      {approved ? "Auto-approved" : "Hold for review"}
    </span>
  );
}

function Kpis({ result }: { result: ReturnType<typeof reconcile> }) {
  const approved = result.status === "APPROVED_FOR_PAYMENT";
  const t = result.totals;
  const net = t.invoiceTotalCents - t.poTotalCents;
  const flagged = result.flaggedLineCount;
  const matched = result.matchedLineCount;
  const total = flagged + matched;

  return (
    <section id="summary" aria-label="Executive summary" className="grid scroll-mt-24 grid-cols-1 gap-4 md:grid-cols-3">
      <div className={cx("card relative overflow-hidden", approved ? "ring-emerald-200" : "ring-rose-200")}>
        <div className={cx("absolute inset-x-0 top-0 h-1", approved ? "bg-emerald-500" : "bg-rose-500")} />
        <div className="text-xs font-medium text-slate-500">Reconciliation Status</div>
        <div className="mt-2.5">
          <StatusBadge approved={approved} />
        </div>
        <p className="mt-2.5 text-xs text-slate-500">
          {approved ? "Exact match on every line: PO, receiving and invoice agree" : `${flagged} ${flagged === 1 ? "line differs" : "lines differ"} from the PO. Exact match required`}
        </p>
      </div>

      <div className="card">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          Net Amount Variance
          <TrendingUp className="size-4 text-slate-400" aria-hidden />
        </div>
        <div className={cx("mt-2 text-2xl font-semibold tracking-tight num", net !== 0 ? "text-rose-700" : "text-slate-900")}>{formatUsd(net, { signed: net !== 0 })}</div>
        <p className="mt-1 text-xs text-slate-500 num">
          Invoice {formatUsd(t.invoiceTotalCents)} − PO {formatUsd(t.poTotalCents)}
        </p>
      </div>

      <div className="card">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          Audit Breakdown
          <ListChecks className="size-4 text-slate-400" aria-hidden />
        </div>
        <div className="mt-2 text-2xl font-semibold tracking-tight num">
          <span className={flagged ? "text-rose-700" : "text-slate-400"}>{flagged} Flagged</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="text-emerald-700">{matched} Matched</span>
        </div>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <div className="bg-rose-500" style={{ width: `${total ? (flagged / total) * 100 : 0}%` }} />
          <div className="bg-emerald-500" style={{ width: `${total ? (matched / total) * 100 : 0}%` }} />
        </div>
        <p className="mt-1.5 text-xs text-slate-500">{total} lines incl. fees and sales tax</p>
      </div>
    </section>
  );
}
