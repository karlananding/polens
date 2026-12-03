import { describe, expect, it } from "vitest";
import { needsEscape, toCsv, toTsv } from "./csv";

describe("spreadsheet formula injection", () => {
  it.each(["=SUM(A1:A2)", "+1+1", "@cmd", "-2+3+cmd|' /C calc'!A0", "-1+1", "=HYPERLINK(\"http://x\")"])("escapes %s", (s) => {
    expect(needsEscape(s)).toBe(true);
    expect(toCsv([[s]]).replace(/^"|"?\r\n$/g, "").startsWith("'")).toBe(true);
    expect(toTsv([[s]]).startsWith("'")).toBe(true);
  });

  it.each(["-12.5", "-3", "42", "12.40", "Widget", "APX-WP-100BK"])("leaves %s alone", (s) => {
    expect(needsEscape(s)).toBe(false);
    expect(toTsv([[s]])).toBe(s);
  });
});

it("CSV escapes a leading tab; TSV replaces it so no formula can start", () => {
  expect(toCsv([["\tx"]])).toBe("'\tx\r\n");
  expect(toTsv([["\t=1+1"]])).toBe(" =1+1");
});
