import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import type { Note } from "@/api/types";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { ClientBadge } from "@/components/ClientBadge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Breadcrumbs, title and meta line of a note. The view and the editor render the same
 * header so switching between them only swaps the buttons on the right; nothing moves.
 */
export function NoteHeader({
  note,
  spaceName,
  title,
  actions,
  status,
}: {
  note: Pick<Note, "id" | "spaceId" | "breadcrumbs" | "title" | "updatedByClient" | "updatedAt" | "version">;
  spaceName?: string;
  /** Overrides the stored title (the editor shows the H1 as it is typed). */
  title?: string | null;
  /** Buttons on the right of the title. */
  actions: ReactNode;
  /** Extra meta at the end of the line, e.g. "editing". */
  status?: ReactNode;
}) {
  const shown = (title === undefined ? note.title : title) || "Untitled";
  return (
    <header className="mb-6">
      {/* Phones: actions share the breadcrumb row so the title runs full width. Wider: beside the title. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 [grid-template-areas:'crumb_actions'_'title_title'] sm:[grid-template-areas:'crumb_crumb'_'title_actions']">
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 flex-wrap items-center gap-1 self-center text-sm text-muted-foreground [grid-area:crumb]"
        >
          <Link to={`/spaces/${note.spaceId}`} className="hover:text-foreground">
            {spaceName ?? "Space"}
          </Link>
          {(note.breadcrumbs ?? []).map((b) => (
            <span key={b.id} className="flex items-center gap-1">
              <ChevronRight className="size-3.5" />
              <Link to={`/notes/${b.id}`} className="max-w-48 truncate hover:text-foreground">
                {b.title || "Untitled"}
              </Link>
            </span>
          ))}
        </nav>
        <h1 className="min-w-0 text-3xl font-semibold leading-tight tracking-tight [grid-area:title]">{shown}</h1>
        <div className="flex shrink-0 items-center gap-1.5 self-start [grid-area:actions]">{actions}</div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <ClientBadge client={note.updatedByClient} />
        <Tooltip>
          <TooltipTrigger asChild>
            <span>updated {timeAgo(note.updatedAt)}</span>
          </TooltipTrigger>
          <TooltipContent>{formatDateTime(note.updatedAt)}</TooltipContent>
        </Tooltip>
        <span>v{note.version}</span>
        <span className="font-mono">{note.id.length > 12 ? note.id.slice(0, 8) + "…" : note.id}</span>
        {status}
      </div>
    </header>
  );
}
