/**
 * Pure wikilink logic for the API: resolution order, anchor matching, backlink context and the
 * rename transform.
 * The database questions are injected as `LinkQueries` so every rule is unit-testable
 * without a database (same pattern as `move-plan.ts`).
 */
import type { Block, ParsedWikilink } from "./core";
import { isValidId, parseWikilink, renameLinkTarget } from "./core";

export type LinkReason = "not_found" | "ambiguous";

export interface LinkCandidate {
  id: string;
  title: string;
}

export interface LinkQueries {
  /** Notes in a space with this exact title (case-insensitive), sibling order, a handful at most. */
  byTitle(spaceId: string, title: string): Promise<LinkCandidate[]>;
  /** Children of `parentId` (null = top level) with this exact title (case-insensitive). */
  byTitleUnder(spaceId: string, parentId: string | null, title: string): Promise<LinkCandidate[]>;
  /** Spaces the link author can see whose name (case-insensitive) or slug equals the prefix. */
  spaceByName(ref: string): Promise<{ id: string }[]>;
}

export interface ResolvedLinkTarget {
  noteId: string | null;
  spaceId: string | null;
  reason: LinkReason | null;
  /** Titles of the colliding notes when `reason` is "ambiguous" (capped). */
  candidates: string[];
}

const MAX_CANDIDATES = 5;

const resolved = (id: string, spaceId: string): ResolvedLinkTarget => ({
  noteId: id,
  spaceId,
  reason: null,
  candidates: [],
});
const ambiguous = (rows: LinkCandidate[]): ResolvedLinkTarget => ({
  noteId: null,
  spaceId: null,
  reason: "ambiguous",
  candidates: rows.slice(0, MAX_CANDIDATES).map((r) => r.title),
});
const notFound: ResolvedLinkTarget = { noteId: null, spaceId: null, reason: "not_found", candidates: [] };

/** Walk a title path (first segment top level), taking the first sibling match like `parent` in create_note. */
async function walkPath(spaceId: string, path: string[], q: LinkQueries): Promise<LinkCandidate | null> {
  let parentId: string | null = null;
  let current: LinkCandidate | null = null;
  for (const segment of path) {
    const rows = await q.byTitleUnder(spaceId, parentId, segment);
    current = rows[0] ?? null;
    if (!current) return null;
    parentId = current.id;
  }
  return current;
}

/**
 * Resolution order (docs/plan): exact title in the note's own space, case-insensitive; then the
 * title path in the own space; then the `Space name:` prefix (exact title, then path, inside it).
 * Several exact title matches → ambiguous. An empty target is not_found.
 */
export async function resolveWikilinkTarget(
  link: ParsedWikilink,
  ownSpaceId: string,
  q: LinkQueries,
): Promise<ResolvedLinkTarget> {
  if (!link.target) return notFound;

  const exact = await q.byTitle(ownSpaceId, link.target);
  if (exact.length === 1) return resolved(exact[0].id, ownSpaceId);

  if (link.path.length > 1) {
    const hit = await walkPath(ownSpaceId, link.path, q);
    if (hit) return resolved(hit.id, ownSpaceId);
  }
  if (exact.length > 1) return ambiguous(exact);

  if (link.space) {
    const innerTitle = link.path.join("/");
    for (const space of await q.spaceByName(link.space)) {
      const inSpace = await q.byTitle(space.id, innerTitle);
      if (inSpace.length === 1) return resolved(inSpace[0].id, space.id);
      if (link.path.length > 1) {
        const hit = await walkPath(space.id, link.path, q);
        if (hit) return resolved(hit.id, space.id);
      }
      if (inSpace.length > 1) return ambiguous(inSpace);
    }
  }
  return notFound;
}

/**
 * Match a `#anchor` inside a note: a block id (headings and components, nested included) or,
 * failing that, a heading's text (case-insensitive). Null when nothing matches.
 */
export function resolveAnchorInBlocks(blocks: Block[], anchor: string | null): string | null {
  if (!anchor) return null;
  const ids = new Set<string>();
  const headings: { id: string; text: string }[] = [];
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.type === "heading") {
        ids.add(b.id);
        headings.push({ id: b.id, text: b.text });
      } else if (b.type === "component") {
        ids.add(b.id);
        if (b.children) walk(b.children);
      }
    }
  };
  walk(blocks);
  if (isValidId(anchor) && ids.has(anchor)) return anchor;
  const needle = anchor.trim().toLowerCase();
  return headings.find((h) => h.text.trim().toLowerCase() === needle)?.id ?? null;
}

function findBlockRaw(blocks: Block[], id: string): string | null {
  for (const b of blocks) {
    if (b.type !== "markdown" && b.id === id) return b.raw;
    if (b.type === "component" && b.children) {
      const inner = findBlockRaw(b.children, id);
      if (inner !== null) return inner;
    }
  }
  return null;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/**
 * The line or component holding a link, for the backlinks panel: the raw of the block the link
 * sits in when it is a component, else the Markdown line containing the link; falls back to "".
 */
export function linkContext(
  markdown: string,
  blocks: Block[],
  fromBlock: string,
  rawTarget: string,
  max = 180,
): string {
  const needle = `[[${rawTarget}]]`;
  if (fromBlock) {
    const raw = findBlockRaw(blocks ?? [], fromBlock);
    if (raw && raw.includes(needle)) return clip(raw, max);
  }
  for (const line of (markdown ?? "").split("\n")) {
    if (line.includes(needle)) return clip(line, max);
  }
  // The link text may differ in case or spacing from the source; settle for the target title.
  const title = rawTarget.split("|")[0].split("#")[0].split("/").pop()?.trim().toLowerCase();
  if (title) {
    for (const line of (markdown ?? "").split("\n")) {
      if (line.toLowerCase().includes(title)) return clip(line, max);
    }
  }
  return "";
}

/** Per-source note: the raw targets inside its `[[…]]` links that must be rewritten. */
export function groupRawTargets(rows: { fromNoteId: string; rawTarget: string }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = out.get(r.fromNoteId) ?? new Set<string>();
    set.add(r.rawTarget);
    out.set(r.fromNoteId, set);
  }
  return out;
}

/**
 * Rename transform for `rewriteWikilinks`: rewrites the given raw targets (the links that resolve
 * to the renamed note) to the new title, keeping any space prefix, path, anchor and label.
 */
export function renameTransform(raws: Set<string>, newTitle: string): (inner: string) => string | null {
  return (inner) => {
    const link = parseWikilink(inner);
    return raws.has(link.raw) ? renameLinkTarget(link, newTitle) : null;
  };
}

/**
 * Cross-space permission: a link's target may render for a reader only when it sits in the
 * note's own space (the reader can already read that space) or in a space they can see.
 * Unresolved targets (no space) are the author's own text and always render.
 */
export function linkVisible(targetSpaceId: string | null, ownSpaceId: string, accessible: Set<string>): boolean {
  return !targetSpaceId || targetSpaceId === ownSpaceId || accessible.has(targetSpaceId);
}
