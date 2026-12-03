/**
 * Fuzzy matching between PO lines and invoice lines.
 *
 * Vendors rarely echo a buyer's PO verbatim: SKUs lose their dashes
 * ("HP-CF258X" → "HPCF258X"), get a vendor prefix, or descriptions are
 * reworded ("Copy Paper, 8.5x11, 20lb, 10 Reams" → "8.5 x 11 20# copy paper
 * case/10rm"). Matching therefore blends a normalized-SKU score with a
 * token-overlap score on the description, then assigns pairs greedily from
 * the most to the least confident.
 */

export function normalizeSku(sku: string): string {
  return sku.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Levenshtein edit distance (iterative, two rows). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

export function skuSimilarity(a: string, b: string): number {
  const na = normalizeSku(a);
  const nb = normalizeSku(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  // A vendor prefix/suffix around the buyer's SKU ("ACME-HPCF258X").
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  if (short.length >= 5 && long.includes(short)) return 0.92;
  return 1 - editDistance(na, nb) / Math.max(na.length, nb.length);
}

const STOPWORDS = new Set(["the", "a", "an", "and", "of", "for", "with", "per", "each", "ea", "pack", "pk", "box", "bx", "ct", "case", "cs"]);

/** Lower-cased, de-pluralised content words; keeps sizes like "8.5x11". */
export function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/(\d)\s*x\s*(\d)/g, "$1x$2")
    .replace(/[^a-z0-9.x]+/g, " ")
    .split(" ")
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map((t) => (t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t));
  return new Set(tokens);
}

/** Sørensen–Dice coefficient over token sets. */
export function descriptionSimilarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return (2 * shared) / (ta.size + tb.size);
}

export interface Matchable {
  sku: string;
  description: string;
}

/** Blend of SKU and description similarity in 0..1. */
export function itemSimilarity(po: Matchable, inv: Matchable): number {
  const sku = skuSimilarity(po.sku, inv.sku);
  const desc = descriptionSimilarity(po.description, inv.description);
  if (sku === 1) return 1;
  const hasBothSkus = normalizeSku(po.sku) !== "" && normalizeSku(inv.sku) !== "";
  if (!hasBothSkus) return desc;
  // Strong SKU agreement or strong description agreement can each carry a match.
  return Math.max(0.6 * sku + 0.4 * desc, sku >= 0.85 ? sku : 0, desc >= 0.75 ? desc * 0.95 : 0);
}

export const MATCH_THRESHOLD = 0.55;

export interface Pairing {
  poIndex: number;
  invIndex: number;
  score: number;
}

/**
 * Greedy one-to-one assignment: every candidate pair over the threshold,
 * highest score first. Ties keep document order so results are stable.
 */
export function pairItems<P extends Matchable, I extends Matchable>(
  poItems: P[],
  invItems: I[],
  similarity: (p: P, i: I) => number = itemSimilarity,
  threshold = MATCH_THRESHOLD,
): Pairing[] {
  const candidates: Pairing[] = [];
  poItems.forEach((p, poIndex) => {
    invItems.forEach((i, invIndex) => {
      const score = similarity(p, i);
      if (score >= threshold) candidates.push({ poIndex, invIndex, score });
    });
  });
  candidates.sort((x, y) => y.score - x.score || x.invIndex - y.invIndex || x.poIndex - y.poIndex);

  const usedPo = new Set<number>();
  const usedInv = new Set<number>();
  const pairs: Pairing[] = [];
  for (const c of candidates) {
    if (usedPo.has(c.poIndex) || usedInv.has(c.invIndex)) continue;
    usedPo.add(c.poIndex);
    usedInv.add(c.invIndex);
    pairs.push(c);
  }
  return pairs;
}
