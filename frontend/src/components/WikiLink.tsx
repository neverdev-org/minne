import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { parseWikilink } from "@minne/core";

/** One outgoing link row of the current note (GET /notes/:id `links`). */
export interface WikiLinkEntry {
  rawTarget: string;
  label?: string | null;
  title?: string | null;
  noteId?: string | null;
  blockId?: string | null;
  reason?: "not_found" | "ambiguous" | null;
  visible?: boolean;
}

interface WikilinksValue {
  /** Space of the rendered note; unresolved links offer to create the note here. */
  spaceId: string;
  byRaw: Map<string, WikiLinkEntry>;
  /** Called when a reader clicks an unresolved link: offer to create the note. */
  onCreate?: (title: string) => void;
}

const Ctx = createContext<WikilinksValue | null>(null);

export function WikilinksProvider({ value, children }: { value: WikilinksValue; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * Renders a `[[Target|label]]` written in a note: a router link when the row resolved and the
 * target is visible, a muted dashed affordance (offer to create) when it did not, and plain
 * text when the target sits in a space the reader cannot see or nothing resolves here at all.
 */
export function WikiLink({ raw }: { raw: string }) {
  const ctx = useContext(Ctx);
  const link = parseWikilink(raw);
  if (!ctx) return <span className="text-muted-foreground">{link.label ?? link.target}</span>;

  const entry = ctx.byRaw.get(link.raw);
  const display = link.label ?? entry?.title ?? (link.path[link.path.length - 1] || link.target);
  if (!entry) return <span>{display}</span>;
  if (entry.visible === false) return <span>{display}</span>;
  if (entry.noteId) {
    const hash = entry.blockId ? `#` + entry.blockId : "";
    return (
      <Link className="wiki-link" to={`/notes/${entry.noteId}${hash}`}>
        {display}
      </Link>
    );
  }
  const title = link.path[link.path.length - 1] ?? link.target;
  if (entry.reason === "ambiguous") {
    return (
      <span
        className="text-muted-foreground underline decoration-dashed underline-offset-4"
        title="Several notes share this title — disambiguate with a path like [[Parent/Title]]"
      >
        {display}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="wiki-unresolved"
      title="No note with this title yet — click to create it"
      onClick={() => ctx.onCreate?.(title)}
    >
      {display}
    </button>
  );
}
