/** Pure thread bookkeeping rules (unit-tested without a DB). */

/** Writes without an explicit thread reuse the caller's latest thread for this long. */
export const THREAD_REUSE_WINDOW_MS = 30 * 60 * 1000;

/** Decide whether the most recent thread (by last write) is still "this conversation". */
export function withinReuseWindow(
  lastWriteAt: Date,
  now: Date = new Date(),
  windowMs = THREAD_REUSE_WINDOW_MS,
): boolean {
  const age = now.getTime() - lastWriteAt.getTime();
  return age >= 0 && age <= windowMs;
}

/**
 * May a write *without* `thread` join this thread? Only if it is recent and nobody
 * has claimed it: a thread becomes claimed the first time a call names it with
 * `thread=<id>`. A conversation that carries its id has shown it does not need the
 * fallback, and letting another chat from the same client fall into it is how two
 * conversations end up merged. Conversations that never pass an id still group.
 */
export function canJoinImplicitly(
  thread: { lastWriteAt: Date; claimedAt: Date | null },
  now: Date = new Date(),
  windowMs = THREAD_REUSE_WINDOW_MS,
): boolean {
  return thread.claimedAt === null && withinReuseWindow(thread.lastWriteAt, now, windowMs);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "10 Nov" — the date half of a derived thread title (UTC, so the server is deterministic). */
export function threadTitleDate(at: Date): string {
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
}

/**
 * Unnamed threads are never named after a note: several conversations about one
 * note would all show the same title. They read "<client> · <date>" instead;
 * lists show the touched note titles underneath.
 */
export function deriveThreadTitle(clientName: string | null, lastWriteAt: Date): string {
  const name = clientName?.trim() || "Client";
  return `${name} · ${threadTitleDate(lastWriteAt)}`;
}

export const THREAD_HINT = (id: string) => `Pass thread=${id} on later calls`;
