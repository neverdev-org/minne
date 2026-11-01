/** Pure thread bookkeeping rules (unit-tested without a DB). */

/** Writes without an explicit thread reuse the caller's latest thread for this long. */
export const THREAD_REUSE_WINDOW_MS = 30 * 60 * 1000;

/** Decide whether the most recent thread (by last write) is still "this conversation". */
export function withinReuseWindow(lastWriteAt: Date, now: Date = new Date(), windowMs = THREAD_REUSE_WINDOW_MS): boolean {
  const age = now.getTime() - lastWriteAt.getTime();
  return age >= 0 && age <= windowMs;
}

/**
 * Unnamed threads get a title from the notes they touched, in order of first
 * touch: "A", "A, B", "A, B +2".
 */
export function deriveThreadTitle(noteTitles: string[], max = 2): string {
  const titles = noteTitles.map((t) => t.trim()).filter(Boolean);
  if (titles.length === 0) return "Empty thread";
  const shown = titles.slice(0, max).join(", ");
  const rest = titles.length - max;
  return rest > 0 ? `${shown} +${rest}` : shown;
}

export const THREAD_HINT = (id: string) => `Pass thread=${id} on later calls`;
