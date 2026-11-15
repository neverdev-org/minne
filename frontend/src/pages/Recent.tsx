import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bot, ChevronRight, Globe, MessageSquare } from "lucide-react";
import { useActivity, useDeleteNote, useMe, usePrependActivity, usePruneActivity, useSpaces } from "@/api/hooks";
import type { ActivityEvent, ActivityKind } from "@/api/types";
import { cn, formatDate, timeAgo } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { EmptyState, ErrorState, SectionTitle } from "@/components/States";
import { CaptureComposer, type CaptureComposerHandle } from "@/components/CaptureComposer";
import { PageSkeleton } from "@/components/ui/skeleton";

const VERB: Record<ActivityKind, string> = {
  created: "created",
  patched: "changed",
  moved: "moved",
  deleted: "deleted",
};

/** YYYY-MM-DD as the browser sees it; the feed groups by local day. */
function localDay(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  if (!y || !m || !d) return dayKey;
  const day = new Date(y, m - 1, d);
  const now = new Date();
  const diff = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - day.getTime()) / 86_400_000,
  );
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return day.toLocaleDateString(undefined, { weekday: "long" });
  return formatDate(day.toISOString());
}

export default function RecentPage() {
  const activity = useActivity();
  const me = useMe();
  const spaces = useSpaces();
  const toast = useToast().toast;
  const prepend = usePrependActivity();
  const prune = usePruneActivity();
  const del = useDeleteNote();
  const composer = useRef<CaptureComposerHandle>(null);
  const [expanded, setExpanded] = useState(false);
  const [params, setParams] = useSearchParams();

  // `/?capture=1` (from the global n shortcut on other pages) opens the composer.
  // Wait for the feed: until it has loaded the page shows a skeleton and the composer is not mounted.
  useEffect(() => {
    if (!params.get("capture") || activity.isLoading) return;
    composer.current?.focus();
    const next = new URLSearchParams(params);
    next.delete("capture");
    setParams(next, { replace: true });
  }, [params, setParams, activity.isLoading]);

  // The global shortcut fired while this page is mounted.
  useCaptureEvent(() => composer.current?.focus());

  const groups = useMemo(() => {
    const events = activity.data?.events ?? [];
    const byDay = new Map<string, ActivityEvent[]>();
    for (const e of events) {
      const key = localDay(e.at);
      const list = byDay.get(key);
      if (list) list.push(e);
      else byDay.set(key, [e]);
    }
    return [...byDay.entries()];
  }, [activity.data]);

  const onSaved = useCallback(
    (note: { id: string; title: string | null; spaceId: string; parentId?: string | null }, spaceName: string) => {
      const at = new Date().toISOString();
      const user = me.data;
      prepend({
        id: `created:${note.id}:web:${user?.id ?? "you"}:${at.slice(0, 10)}`,
        at,
        day: at.slice(0, 10),
        kind: "created",
        note: { id: note.id, title: note.title || "Untitled", spaceId: note.spaceId, spaceName },
        actor: user
          ? { kind: "web", userId: user.id, displayName: user.displayName || user.username }
          : { kind: "web", userId: "you", displayName: "You" },
        count: 1,
        threadIds: [],
      });
      toast({
        title: `Saved to ${spaceName}`,
        description: note.title || undefined,
        tone: "success",
        durationMs: 10_000,
        action: {
          label: "Undo",
          onClick: () =>
            del.mutate(
              { id: note.id, spaceId: note.spaceId, parentId: note.parentId ?? null },
              {
                onSuccess: () => {
                  prune(note.id);
                  toast({ title: "Deleted", description: note.title || undefined });
                },
              },
            ),
        },
      });
    },
    [me.data, prepend, toast, del, prune],
  );

  if (activity.isLoading) return <PageSkeleton />;
  if (activity.isError) return <ErrorState error={activity.error} retry={() => activity.refetch()} />;

  const home = spaces.data?.[0];
  const events = activity.data?.events ?? [];

  return (
    <div className="mx-auto max-w-3xl">
      <CaptureComposer ref={composer} onSaved={onSaved} onOpenChange={setExpanded} />

      <header className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight">Recent</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Who wrote what, day by day.</p>
      </header>

      <div className={cn("transition-opacity", expanded && "pointer-events-none opacity-45")}>
        {events.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title="Nothing yet"
            description={
              <>
                Activity appears when you or a connected client writes notes.{" "}
                <Link to="/settings/connect" className="text-link underline-offset-2 hover:underline">
                  Connect a client
                </Link>
                , or write one above.
              </>
            }
          />
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map(([day, list]) => (
              <section key={day}>
                <SectionTitle>{dayLabel(day)}</SectionTitle>
                <div className="flex flex-col">
                  {list.map((e) => (
                    <ActivityLine
                      key={e.id}
                      event={e}
                      isMe={e.actor.kind === "web" && e.actor.userId === me.data?.id}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <div className="mt-8 flex items-center gap-4 border-t pt-4 text-xs">
          <Link to="/threads" className="text-link underline-offset-2 hover:underline">
            All threads
          </Link>
          {home && (
            <Link to={`/spaces/${home.id}`} className="text-link underline-offset-2 hover:underline">
              All notes
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function actorText(e: ActivityEvent, isMe: boolean): string {
  if (e.actor.kind === "web") return isMe ? "You" : e.actor.displayName || "You";
  return e.actor.clientName || "A client";
}

function countText(count: number): string {
  if (count === 2) return " twice";
  if (count > 2) return ` ${count} times`;
  return "";
}

function ActivityLine({ event: e, isMe }: { event: ActivityEvent; isMe: boolean }) {
  const verb = VERB[e.kind];
  const count = countText(e.count);
  const threadHref = e.threadIds.length === 1 ? `/threads/${e.threadIds[0]}` : null;
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-muted/50">
      {e.actor.kind === "web" ? (
        <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      ) : (
        <Bot className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      )}
      <p className="min-w-0 flex-1 truncate text-muted-foreground">
        <span className="text-foreground">{actorText(e, isMe)}</span> {verb}{" "}
        {e.note ? (
          <Link to={`/notes/${e.note.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
            {e.note.title}
          </Link>
        ) : (
          <span className="italic">a deleted note</span>
        )}
        {count}
        {e.kind === "moved" && e.note ? <span> to {e.note.spaceName}</span> : null}
      </p>
      {threadHref && (
        <Link
          to={threadHref}
          title="Open the conversation"
          className="hidden shrink-0 text-muted-foreground hover:text-foreground md:inline-flex"
        >
          <ChevronRight className="size-4" />
        </Link>
      )}
      <span className="shrink-0 text-xs text-muted-foreground" title={e.at}>
        {timeAgo(e.at)}
      </span>
    </div>
  );
}

/** Focus the composer when the global shortcut fires on this page. */
function useCaptureEvent(focus: () => void): void {
  const cb = useRef(focus);
  cb.current = focus;
  useEffect(() => {
    const on = () => cb.current();
    window.addEventListener("minne:capture", on);
    return () => window.removeEventListener("minne:capture", on);
  }, []);
}
