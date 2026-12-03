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
    throw new Error(message);
  }

  throw new Error("Unsupported file type. Use PDF, XLSX, XLS or CSV.");
}
