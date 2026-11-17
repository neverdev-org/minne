import { Link } from "react-router-dom";
import { MessageSquare } from "lucide-react";
import type { Thread } from "@/api/types";
import { clientLabel, timeAgo, cn } from "@/lib/utils";
import { ClientBadge } from "./ClientBadge";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Mirrors the server's rule: unnamed threads read "<client> · <date>", never a note title. */
export function threadTitle(t: Thread): string {
  if (t.title) return t.title;
  const who = t.clientName?.trim() || clientLabel(t.clientId);
  const d = new Date(t.lastWriteAt);
  const day = Number.isNaN(d.getTime()) ? "" : ` · ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return `${who}${day}`;
}

/** Note titles an unnamed thread touched, shown under the derived title in lists. */
export function threadNoteTitles(t: Thread): string {
  const names = (t.notes ?? []).map((n) => n.title).filter(Boolean) as string[];
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} +${names.length - 3}` : shown;
}

export function ThreadCard({ thread, className }: { thread: Thread; className?: string }) {
  const notes = thread.notes ?? [];
  const unnamed = thread.named === false ? threadNoteTitles(thread) : "";
  return (
    <Link
      to={`/threads/${thread.id}`}
      className={cn(
        "group flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none",
        className,
      )}
    >
      <MessageSquare className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="truncate text-[0.95rem] font-medium">{threadTitle(thread)}</span>
          <span className="shrink-0 text-xs text-muted-foreground" title={thread.lastWriteAt}>
            {timeAgo(thread.lastWriteAt)}
          </span>
        </div>
        {thread.summary && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{thread.summary}</p>}
        {/* An unnamed thread is titled after its client, so the chip would say the same thing twice. */}
        {thread.named === false ? (
          unnamed && <p className="mt-0.5 truncate text-sm text-muted-foreground">{unnamed}</p>
        ) : (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <ClientBadge client={thread.clientId} name={thread.clientName} />
            {notes.length > 0 && (
              <span>
                {notes.length} {notes.length === 1 ? "note" : "notes"}
              </span>
            )}
          </div>
        )}
      </div>
    </Link>
  );
}
