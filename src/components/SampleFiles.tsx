"use client";

import { Download, FileSpreadsheet, Loader2, Shuffle, Table2 } from "lucide-react";
import { useState } from "react";
import { downloadBlob, downloadText, toCsv } from "@/lib/csv";
import { buildAltInvoiceXlsx, poErpRows } from "@/lib/sample-files";
import { DEFAULT_SCENARIO, getScenario } from "@/lib/scenarios";
import { cx } from "./ui";

type FileId = "po" | "xlsx";

const FILES: { id: FileId; label: string; name: string; slot: string; columns: string; note?: string; icon: typeof Table2; tint: string }[] = [
  {
    id: "po",
    label: "Download Sample PO (.csv)",
    name: "Sample_PO_2026.csv",
    slot: "PO slot",
    columns: "Line_No · Item_SKU · Product_Description · Order_Qty · Unit_Cost · Line_Total",
    note: "Internal ERP export",
    icon: Table2,
    tint: "text-emerald-700 bg-emerald-50 ring-emerald-200",
  },
  {
    id: "xlsx",
    label: "Download Sample Invoice (.xlsx)",
    name: "Sample_Vendor_Invoice.xlsx",
    slot: "Invoice slot",
    columns: "Amount · Qty_Shipped · Item_Name · Part_Code · Price_Each",
    note: "Vendor packing slip, letterhead rows, header on row 5",
    icon: FileSpreadsheet,
    tint: "text-sky-700 bg-sky-50 ring-sky-200",
  },
];

/** The downloadable set is the Hold for Review demo (Apex Industrial Supply Co.). Built in the browser, no API key. */
export function SampleFiles() {
  const [busy, setBusy] = useState<FileId | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (id: FileId) => {
    const { po, invoice } = getScenario(DEFAULT_SCENARIO);
    setBusy(id);
    setError(null);
    try {
      if (id === "po") downloadText("Sample_PO_2026.csv", toCsv(poErpRows(po)));
      if (id === "xlsx") downloadBlob("Sample_Vendor_Invoice.xlsx", await buildAltInvoiceXlsx(invoice, po.documentNumber));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't generate the sample file.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mb-5 rounded-xl bg-gradient-to-br from-indigo-50/80 to-white p-4 ring-1 ring-indigo-100">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Test the real upload path</h3>
          <p className="text-xs text-slate-500">Files behind the Hold for Review demo (Apex Industrial Supply Co.). Download, edit if you like, then drop them into the slots below. Parsed entirely in your browser.</p>
        </div>
      </div>

      <div className="mt-3 grid gap-2.5 md:grid-cols-2">
        {FILES.map((f) => {
          const Icon = f.icon;
          return (
            <div key={f.id} className="flex flex-col rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <div className="flex items-center gap-2">
                <span className={cx("grid size-7 shrink-0 place-items-center rounded-md ring-1 ring-inset", f.tint)}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900">{f.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {f.note} · {f.slot}
                  </div>
                </div>
              </div>
              <p className="mt-2 flex-1 font-mono text-[10.5px] leading-relaxed text-slate-500">{f.columns}</p>
              <button type="button" className="btn-secondary mt-2.5 w-full text-xs" onClick={() => download(f.id)} disabled={busy !== null}>
                {busy === f.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Download className="size-3.5" aria-hidden />}
                {f.label}
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-3 flex items-start gap-2 rounded-lg bg-white/70 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200">
        <Shuffle className="mt-0.5 size-3.5 shrink-0 text-indigo-600" aria-hidden />
        <span>
          Notice how the Sample PO (.csv) and Sample Invoice (.xlsx) use different column orders, column names and file formats, and the invoice opens with letterhead rows.{" "}
          <strong className="font-semibold text-slate-900">PO Lens automatically normalizes both.</strong>
        </span>
      </p>
      {error && (
        <p className="mt-2 text-xs text-rose-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
