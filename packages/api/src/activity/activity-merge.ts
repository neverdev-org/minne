/** Pure activity feed rules (unit-tested without a DB). */

export type ActivityKind = "created" | "patched" | "moved" | "deleted";

/** One raw event row straight from the database, newest-first. */
export interface ActivityRow {
  kind: ActivityKind;
  at: string;
  noteId: string;
  noteTitle: string;
  spaceId: string;
  spaceName: string;
  actorKind: "client" | "web";
  actorId: string;
  actorName: string;
  threadId: string | null;
}

export interface ActivityEvent {
  /** Stable per merged line: kind, note, actor and UTC day. */
  id: string;
  /** Latest time in the merged group (ISO). */
  at: string;
  /** YYYY-MM-DD in the server's UTC day; the web regroups by local day from `at`. */
  day: string;
  kind: ActivityKind;
  /** Null once the note is gone (deleted events). */
  note: { id: string; title: string; spaceId: string; spaceName: string } | null;
  actor:
    | { kind: "client"; clientId: string; clientName: string }
    | { kind: "web"; userId: string; displayName: string };
  count: number;
  threadIds: string[];
}

/** YYYY-MM-DD of an ISO timestamp, as the server sees it (UTC). */
export function activityDay(at: string): string {
  return at.slice(0, 10);
}

/** Cap on the conversations a single line remembers as its tap targets. */
const THREAD_CAP = 20;

/**
 * Merge raw events into feed lines: same note + same actor + same UTC day collapse
 * into one line carrying the count, the latest time and the kind of the latest
 * event. Input order is irrelevant; output is newest first, ties by id.
 */
export function mergeActivity(rows: ActivityRow[], limit = 40): ActivityEvent[] {
  const groups = new Map<string, { event: ActivityEvent; noteId: string; actorKey: string }>();
  for (const row of rows) {
    const day = activityDay(row.at);
    const actorKey = row.actorKind === "web" ? `web:${row.actorId}` : `client:${row.actorId}`;
    const key = `${row.noteId}\u0000${row.actorKind}\u0000${row.actorName.toLowerCase()}\u0000${day}`;
    const existing = groups.get(key);
    if (existing) {
      const { event } = existing;
      event.count += 1;
      if (row.at >= event.at) {
        event.at = row.at;
        event.kind = row.kind;
        event.note =
          row.kind === "deleted"
            ? null
            : { id: row.noteId, title: row.noteTitle, spaceId: row.spaceId, spaceName: row.spaceName };
        event.id = `${event.kind}:${existing.noteId}:${existing.actorKey}:${day}`;
      }
      if (row.threadId && event.threadIds.length < THREAD_CAP && !event.threadIds.includes(row.threadId)) {
        event.threadIds.push(row.threadId);
      }
      continue;
    }
    const event: ActivityEvent = {
      id: `${row.kind}:${row.noteId}:${actorKey}:${day}`,
      at: row.at,
      day,
      kind: row.kind,
      note:
        row.kind === "deleted"
          ? null
          : { id: row.noteId, title: row.noteTitle, spaceId: row.spaceId, spaceName: row.spaceName },
      actor:
        row.actorKind === "web"
          ? { kind: "web", userId: row.actorId, displayName: row.actorName }
          : { kind: "client", clientId: row.actorId, clientName: row.actorName },
      count: 1,
      threadIds: row.threadId ? [row.threadId] : [],
    };
    groups.set(key, { event, noteId: row.noteId, actorKey });
  }
  const merged = [...groups.values()]
    .map((g) => g.event)
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  return merged.slice(0, Math.max(Math.floor(limit), 1));
}
