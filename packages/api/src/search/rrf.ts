/** Reciprocal rank fusion and result grouping (pure). */

export const RRF_K = 60;

/**
 * Merge ranked lists of keys. Each list contributes 1/(k + rank) per key;
 * keys are returned best-first. Ties keep the order of first appearance.
 */
export function rrfMerge(lists: string[][], k = RRF_K): { key: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((key, index) => {
      scores.set(key, (scores.get(key) ?? 0) + 1 / (k + index + 1));
    });
  }
  return [...scores.entries()].map(([key, score]) => ({ key, score })).sort((a, b) => b.score - a.score);
}

/** Keep at most `max` entries per group, preserving order. */
export function capPerGroup<T>(items: T[], groupOf: (item: T) => string, max = 2): T[] {
  const counts = new Map<string, number>();
  const out: T[] = [];
  for (const item of items) {
    const g = groupOf(item);
    const n = counts.get(g) ?? 0;
    if (n < max) {
      counts.set(g, n + 1);
      out.push(item);
    }
  }
  return out;
}

/**
 * Raw RRF sums (about 1/60 per list a hit appears in) mean nothing to a reader.
 * Scale so the best hit is 1 and the rest are relative to it.
 */
export function normalizeScores<T extends { score: number }>(hits: T[]): T[] {
  const top = hits[0]?.score ?? 0;
  if (top <= 0) return hits;
  return hits.map((h) => ({ ...h, score: h.score / top }));
}
