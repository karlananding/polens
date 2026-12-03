/**
 * Browser-side document ingestion.
 *   .csv          → PapaParse (never leaves the browser)
 *   .xlsx / .xls  → SheetJS, lazy-loaded (never leaves the browser)
 *   .pdf / .txt   → POST /api/parse-document (Gemini structured extraction)
 */

import { parseTable, type Cell } from "./normalize";
import type { DocumentData, DocumentKind } from "./types";

export const ACCEPT = ".pdf,.xlsx,.xls,.csv,.txt";
const MAX_SHEET_BYTES = 10 * 1024 * 1024;
const MAX_PDF_BYTES = 4 * 1024 * 1024;

type ApiReply = { document?: DocumentData; error?: string };

export type ParseStage = "reading" | "extracting" | "done";

export function isAiFile(file: File) {
  return /\.(pdf|txt)$/i.test(file.name) || file.type === "application/pdf";
}

export async function parseDocumentFile(file: File, kind: DocumentKind, onStage?: (s: ParseStage) => void, signal?: AbortSignal): Promise<DocumentData> {
  const name = file.name.toLowerCase();
  onStage?.("reading");

  if (name.endsWith(".csv")) {
    if (file.size > MAX_SHEET_BYTES) throw new Error("CSV is larger than 10 MB.");
    const Papa = (await import("papaparse")).default;
    const text = await file.text();
    const { data } = Papa.parse<string[]>(text, { skipEmptyLines: false });
    return parseTable(data, kind, "csv", file.name).doc;
  }

  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    if (file.size > MAX_SHEET_BYTES) throw new Error("Spreadsheet is larger than 10 MB.");
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true, dense: true });
    // Try every sheet: workbooks often lead with a cover or notes tab.
    let lastError: unknown = null;
    for (const sheetName of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[sheetName], { header: 1, defval: "", raw: true, blankrows: true });
      try {
        return parseTable(rows, kind, "xlsx", file.name).doc;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("No sheet with line items was found.");
  }

  if (isAiFile(file)) {
    if (file.size > MAX_PDF_BYTES) throw new Error("PDFs up to 4 MB are supported in this demo.");
    const body = new FormData();
    body.set("kind", kind);
    body.set("file", file);
    onStage?.("extracting");
    let res: Response | null = null;
    let json = null as ApiReply | null;
    try {
      res = await fetch("/api/parse-document", { method: "POST", body, signal });
      json = (await res.json().catch(() => null)) as ApiReply | null;
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    if (res?.ok && json?.document) {
      onStage?.("done");
      return json.document;
    }
    const message = json?.error || (res ? `Extraction failed (HTTP ${res.status}).` : "Couldn't reach the extraction service (offline?).");
    // Service unavailable (offline, no API key, rate-limited, upstream error): PO Lens's
    // own sample PDFs still load, clearly labeled. Never applies to other PDFs.
    const unavailable = !res || res.status === 429 || res.status >= 500;
    if (unavailable) {
      const fallback = await sampleFallback(file, kind, message);
      if (fallback) return fallback;
    }
    throw new Error(message);
  }

  throw new Error("Unsupported file type. Use PDF, XLSX, XLS or CSV.");
}

async function sampleFallback(file: File, kind: DocumentKind, reason: string): Promise<DocumentData | null> {
  const [{ readSampleTag }, { SCENARIOS, getScenario }] = await Promise.all([import("./sample-files"), import("./scenarios")]);
  const tag = readSampleTag(new Uint8Array(await file.arrayBuffer()));
  if (!tag || !SCENARIOS.some((s) => s.id === tag.scenarioId)) return null;
  if (tag.kind !== kind) {
    throw new Error(`This is the sample ${tag.kind === "INVOICE" ? "vendor invoice" : "purchase order"}. Drop it in the ${tag.kind === "INVOICE" ? "Vendor Invoice" : "Purchase Order"} slot.`);
  }
  const s = getScenario(tag.scenarioId as (typeof SCENARIOS)[number]["id"]);
  const doc = kind === "PO" ? s.po : s.invoice;
  return {
    ...doc,
    source: "pdf-sample",
    fileName: file.name,
    warnings: [
      `AI extraction unavailable (${reason}) Recognized this PO Lens sample PDF by its embedded ID and loaded its known contents instead. Other PDFs need the AI service.`,
    ],
  };
}
