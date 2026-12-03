/** Small, dependency-free CSV / TSV writers. */

export type OutCell = string | number | null | undefined;

/**
 * Spreadsheet formula injection: a cell starting with = + - @ (or tab / CR) can run as a
 * formula when opened in Excel. Only plain numbers like "-12.5" are left as they are, so
 * payloads such as "-2+3+cmd|' /C calc'!A0" are neutralized too.
 */
export function needsEscape(s: string): boolean {
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s);
}

function csvCell(v: OutCell): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  const safe = needsEscape(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: OutCell[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Tab-separated for pasting straight into Excel / Google Sheets. */
export function toTsv(rows: OutCell[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const s = v === null || v === undefined ? "" : String(v).replace(/[\t\r\n]+/g, " ");
          return needsEscape(s) ? `'${s}` : s;
        })
        .join("\t"),
    )
    .join("\n");
}

export function downloadText(filename: string, text: string, mime = "text/csv;charset=utf-8") {
  // BOM so Excel opens UTF-8 CSVs (em dashes, ×) correctly.
  downloadBlob(filename, new Blob(["﻿", text], { type: mime }));
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
