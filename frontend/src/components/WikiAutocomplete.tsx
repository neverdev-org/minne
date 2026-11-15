import { useMemo } from "react";
import { useSpaces, useSpaceNotes } from "@/api/hooks";
import { cn } from "@/lib/utils";

/** One pickable completion: the inner text of the wikilink, with a hint line. */
export interface WikiSuggestion {
  /** What goes between the brackets when picked (may carry a `Space:` prefix). */
  inner: string;
  /** What the row shows; defaults to `inner`. */
  label?: string;
  hint: string;
}

/** The `[[` token the caret sits in, or null. Returns its start offset and the typed query. */
export function activeWikiToken(text: string, caret: number): { start: number; query: string } | null {
  const upto = text.slice(0, caret);
  const open = upto.lastIndexOf("[[");
  if (open < 0) return null;
  const query = upto.slice(open + 2);
  if (query.includes("]") || query.includes("\n")) return null;
  return { start: open, query };
}

/**
 * Titles to offer for the token: the note titles of the current space, and — once a `:` is
 * typed — those of the space whose name matches the prefix. Space names are offered as
 * prefixes whenever there is no exact match yet.
 */
export function useWikiSuggestions(spaceId: string | undefined, query: string) {
  const spaces = useSpaces();
  const colon = query.indexOf(":");
  const prefix = colon < 0 ? null : query.slice(0, colon);
  const rest = colon < 0 ? query : query.slice(colon + 1);

  // The space the titles come from: the current one, or the one the typed prefix names.
  const targetSpace = useMemo(() => {
    if (!prefix)
      return (spaces.data ?? []).find((s) => s.id === spaceId) ?? (spaceId ? { id: spaceId, name: null } : undefined);
    const p = prefix.trim().toLowerCase();
    return (spaces.data ?? []).find((s) => s.name.toLowerCase().startsWith(p) || (s.slug ?? "").startsWith(p));
  }, [prefix, spaces.data, spaceId]);
  const target = targetSpace?.id;

  const notes = useSpaceNotes(target, rest);

  return useMemo(() => {
    const norm = rest.trim().toLowerCase();
    const starts = (s: string) => s.toLowerCase().startsWith(norm);
    const has = (s: string) => s.toLowerCase().includes(norm);
    // A title from another space is inserted with that space's real name as prefix, since a bare
    // title only resolves inside the note's own space (the typed prefix is replaced along with it).
    const spaceName = prefix ? (targetSpace?.name ?? prefix) : null;
    const title: (n: { id: string; title: string | null }) => WikiSuggestion = (n) => ({
      inner: spaceName ? `${spaceName}:${n.title || n.id}` : n.title || n.id,
      label: n.title || n.id,
      hint: spaceName ?? "this space",
    });
    const matched = (notes.data ?? [])
      .filter((n) => starts(n.title ?? ""))
      .concat((notes.data ?? []).filter((n) => !starts(n.title ?? "") && has(n.title ?? "")));
    const items = matched.slice(0, 12).map(title);
    if (!prefix) {
      const others = (spaces.data ?? [])
        .filter((s) => s.id !== spaceId && (s.name.toLowerCase().includes(norm) || (s.slug ?? "").includes(norm)))
        .slice(0, 4)
        .map((s) => ({ inner: `${s.name}:`, hint: "other space" }));
      items.push(...others);
    }
    return { items, loading: notes.isFetching && !!target };
  }, [notes.data, notes.isFetching, target, targetSpace, prefix, rest, spaceId, spaces.data]);
}

export function WikiSuggestionList({
  items,
  active,
  onPick,
  onHover,
}: {
  items: WikiSuggestion[];
  active: number;
  onPick: (item: WikiSuggestion) => void;
  onHover: (index: number) => void;
}) {
  return (
    <ul
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA allows ul/li as listbox/option; focus stays in the editor.
      role="listbox"
      aria-label="Note titles"
      className="absolute left-2 top-full z-20 mt-1 max-h-60 w-72 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      {items.map((item, i) => (
        // The option is picked through the button inside it or the editor's arrow keys, so it needs no tab stop.
        // biome-ignore lint/a11y/useFocusableInteractive: see above
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA allows li as option
        <li key={item.inner} role="option" aria-selected={i === active}>
          <button
            type="button"
            className={cn(
              "flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm",
              i === active ? "bg-muted text-foreground" : "hover:bg-muted/60",
            )}
            onMouseEnter={() => onHover(i)}
            onClick={(e) => {
              e.preventDefault();
              onPick(item);
            }}
          >
            <span className="min-w-0 flex-1 truncate">{item.label ?? item.inner}</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">{item.hint}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
