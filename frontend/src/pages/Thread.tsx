import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, Eye, FilePlus2, Pencil } from "lucide-react";
import { useThread } from "@/api/hooks";
import type { Thread, ThreadAction, ThreadNoteEntry } from "@/api/types";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";
import { ClientBadge } from "@/components/ClientBadge";
import { threadTitle } from "@/components/ThreadCard";
import { ErrorState, EmptyState } from "@/components/States";
import { PageSkeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

/** Normalise the detail payload: `actions[]` if present, else `notes[]` carrying action/at. */
export function threadEntries(t: Thread): ThreadNoteEntry[] {
  const titles = new Map<string, string | null>();
  for (const n of t.notes ?? []) titles.set(n.id, n.title);
  let entries: ThreadNoteEntry[] = [];
  if (t.actions && t.actions.length > 0) {
    entries = t.actions.map((a) => ({ ...a, title: a.title ?? titles.get(a.noteId) ?? null }));
  } else {
    // The API nests per-note actions: notes[].actions[{action, at}].
    entries = (t.notes ?? []).flatMap((n) => {
      if (n.actions && n.actions.length > 0) {
        return n.actions.map((a) => ({ noteId: n.id, title: n.title, action: a.action, at: a.at }));
      }
      return [{ noteId: n.id, title: n.title, action: n.action ?? "patched", at: n.at ?? n.updatedAt }];
    });
  }
  return entries.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
}

const ACTION: Record<ThreadAction, { label: string; icon: typeof Check; variant: "success" | "info" | "outline" }> = {
  created: { label: "created", icon: FilePlus2, variant: "success" },
  patched: { label: "patched", icon: Pencil, variant: "info" },
  read: { label: "read", icon: Eye, variant: "outline" },
};

export default function ThreadPage() {
  const { id } = useParams<{ id: string }>();
  const thread = useThread(id);
  if (thread.isLoading) return <PageSkeleton />;
  if (thread.isError) return <ErrorState error={thread.error} retry={() => thread.refetch()} />;
  const t = thread.data!;
  const entries = threadEntries(t);
  const decisions = Array.isArray(t.decisions) ? t.decisions.map((d) => (typeof d === "string" ? d : JSON.stringify(d))) : [];

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/threads" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Threads
      </Link>
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <ClientBadge client={t.clientId} name={t.clientName} />
          <span className="text-xs text-muted-foreground" title={formatDateTime(t.startedAt)}>
            started {timeAgo(t.startedAt)}
          </span>
          <span className="text-xs text-muted-foreground" title={formatDateTime(t.lastWriteAt)}>
            · last write {timeAgo(t.lastWriteAt)}
          </span>
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{threadTitle(t)}</h1>
        {t.summary && <p className="mt-2 text-[0.95rem] leading-relaxed text-muted-foreground">{t.summary}</p>}
        {decisions.length > 0 && (
          <div className="mt-4 rounded-xl border bg-card px-4 py-3">
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Decisions</div>
            <ul className="flex flex-col gap-1 text-sm">
              {decisions.map((d, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check className="mt-1 size-3.5 shrink-0 text-tone-tip" strokeWidth={3} />
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </header>

      <section>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Notes touched</h2>
        {entries.length === 0 ? (
          <EmptyState title="No notes recorded for this thread" />
        ) : (
          <ol className="relative ml-2 border-l pl-6">
            {entries.map((e, i) => {
              const a = ACTION[e.action] ?? ACTION.patched;
              const Icon = a.icon;
              return (
                <li key={`${e.noteId}-${e.at}-${i}`} className="relative pb-5 last:pb-0">
                  <span
                    className={cn(
                      "absolute -left-[31px] top-0.5 flex size-[14px] items-center justify-center rounded-full border-2 bg-card",
                      e.action === "created" ? "border-tone-tip" : e.action === "patched" ? "border-tone-info" : "border-border",
                    )}
                    aria-hidden
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={a.variant}>
                      <Icon /> {a.label}
                    </Badge>
                    <Link to={`/notes/${e.noteId}`} className="text-[0.95rem] font-medium hover:underline">
                      {e.title || "Untitled"}
                    </Link>
                    <span className="text-xs text-muted-foreground" title={formatDateTime(e.at)}>
                      {timeAgo(e.at)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
