"use client";

import { AlertTriangle, FileSpreadsheet, FileText, Loader2, Sparkles, UploadCloud } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ACCEPT } from "@/lib/parse-file";
import type { DocumentData, DocumentKind } from "@/lib/types";
import { cx } from "./ui";

export interface DropState {
  busy: boolean;
  ai: boolean;
  fileName?: string;
  error?: string;
  startedAt?: number;
}

const SOURCE_LABEL: Record<DocumentData["source"], string> = {
  sample: "Demo scenario",
  csv: "CSV · parsed in browser",
  xlsx: "Excel · parsed in browser",
  pdf: "PDF · AI-extracted",
  "pdf-sample": "PDF · offline sample fallback",
  text: "Text · AI-extracted",
};

/** Typical Gemini Flash latency for a 1–3 page PDF. */
const EXPECTED_AI_SECONDS = 12;

function useElapsed(active: boolean, startedAt?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [active]);
  return active && startedAt ? Math.max(0, (now - startedAt) / 1000) : 0;
}

export function Dropzone({
  kind,
  doc,
  state,
  onFile,
}: {
  kind: DocumentKind;
  doc: DocumentData | null;
  state: DropState;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const elapsed = useElapsed(state.busy && state.ai, state.startedAt);
  // Eases toward 95% so the bar keeps moving if Gemini is slower than usual.
  const pct = state.busy && state.ai ? Math.min(95, 95 * (1 - Math.exp(-elapsed / (EXPECTED_AI_SECONDS / 2)))) : 0;
  const title = kind === "PO" ? "Purchase Order (PO)" : "Vendor Invoice";
  const itemCount = doc ? doc.lineItems.length : 0;
  const total = doc
    ? doc.lineItems.reduce((s, l) => s + Math.round(l.qty * l.unitPrice * 100), 0) + doc.fees.reduce((s, f) => s + Math.round(f.amount * 100), 0) + Math.round(doc.tax * 100)
    : 0;
  const warnings = doc?.warnings ?? [];

  return (
    <div
      className={cx(
        "relative flex min-h-44 flex-col rounded-2xl border-2 border-dashed bg-white p-4 transition-colors",
        over ? "border-indigo-500 bg-indigo-50/60" : state.error ? "border-rose-300" : "border-slate-300 hover:border-indigo-400",
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !state.busy) onFile(f);
      }}
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        aria-label={`Upload ${title}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">{kind === "PO" ? "Step 1" : "Step 2"}</div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        </div>
        <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => input.current?.click()} disabled={state.busy}>
          <UploadCloud className="size-3.5" aria-hidden />
          {doc ? "Replace" : "Browse"}
        </button>
      </div>

      {state.busy ? (
        <div className="mt-4 flex flex-1 flex-col justify-center" role="status" aria-live="polite">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
            {state.ai ? <Sparkles className="size-4 text-indigo-600" aria-hidden /> : <Loader2 className="size-4 animate-spin text-indigo-600" aria-hidden />}
            {state.ai ? "Gemini is extracting line items & fees…" : "Parsing spreadsheet…"}
          </div>
          <p className="mt-1 truncate text-xs text-slate-500">{state.fileName}</p>
          {state.ai && (
            <>
              <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="absolute inset-y-0 left-0 rounded-full bg-indigo-600 transition-[width] duration-200" style={{ width: `${pct}%` }} />
                <div className="po-shimmer absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/60 to-transparent" />
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-slate-500 num">
                <span>Structured output → JSON schema → deterministic checks</span>
                <span>{elapsed.toFixed(1)}s</span>
              </div>
            </>
          )}
        </div>
      ) : doc ? (
        <div className="mt-3 flex flex-1 flex-col">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600">
              {doc.source === "pdf" || doc.source === "pdf-sample" || doc.source === "text" ? <FileText className="size-4.5" /> : <FileSpreadsheet className="size-4.5" />}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900">{doc.documentNumber || doc.fileName || "Untitled document"}</div>
              <div className="truncate text-xs text-slate-500">{doc.vendor || "Vendor not detected"}</div>
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
              <dt className="text-slate-500">Lines</dt>
              <dd className="font-semibold text-slate-900 num">{itemCount}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
              <dt className="text-slate-500">Fees</dt>
              <dd className="font-semibold text-slate-900 num">{doc.fees.length}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
              <dt className="text-slate-500">Total</dt>
              <dd className="font-semibold text-slate-900 num">{(total / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}</dd>
            </div>
          </dl>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-3 text-[11px]">
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 ring-1 ring-indigo-100">{SOURCE_LABEL[doc.source]}</span>
            {doc.fileName && doc.source !== "sample" && <span className="truncate text-slate-500">{doc.fileName}</span>}
          </div>
          {warnings.length > 0 && (
            <details className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">
              <summary className="cursor-pointer font-medium">
                {warnings.length} parsing note{warnings.length === 1 ? "" : "s"}
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="mt-3 flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl text-center text-slate-500 hover:text-slate-700"
        >
          <UploadCloud className="size-6 text-slate-400" aria-hidden />
          <span className="text-sm font-medium">Drop a file or click to browse</span>
          <span className="text-xs">PDF (AI extraction) · XLSX · XLS · CSV</span>
        </button>
      )}

      {state.error && !state.busy && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800 ring-1 ring-rose-200" role="alert">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
          {state.error}
        </p>
      )}
    </div>
  );
}
