// Wikilink syntax: `[[Target]]`, `[[Target|label]]`, `[[Target#anchor]]`, `[[Parent/Child]]`,
// `[[Space name:Target]]`. Parsing and text rewriting only — resolution against the database
// lives in @minne/api. `rewriteWikilinks` touches exactly the regions `parseNote` collects
// links from: prose and text-component bodies (not code, not mermaid, not headings).

import type { Nodes } from "mdast";
import { parseMdast, scan, type ScanItem } from "./scan.js";
import { isComponentName } from "./schemas.js";

/** `[[inner]]` — inner may carry `|label`; never crosses a line, never nests brackets. */
export const WIKILINK_RE = /\[\[([^\]\n]+)\]\]/g;

export interface ParsedWikilink {
  /** Inner text as written (`Target#h2|label`), trimmed. */
  raw: string;
  /** Everything before `|`, trimmed. */
  head: string;
  /** Text from `[[Target|label]]`; null when no `|` was written. */
  label: string | null;
  /** The note reference: `head` without the anchor. May contain a `Space:` prefix and `/` path. */
  target: string;
  /** The part before the first `:` of the target; null for same-space links. */
  space: string | null;
  /** Title path from the target (last segment = title), with the space prefix stripped. Empty if the target is empty. */
  path: string[];
  /** Text after `#` (block id or heading text); null when no `#` was written. */
  anchor: string | null;
}

/** Split one wikilink's inner text. A second `:` stays in the title (`[[Work:a:b]]` → space "Work"). */
export function parseWikilink(inner: string): ParsedWikilink {
  const raw = inner.trim();
  const bar = raw.indexOf("|");
  const head = (bar < 0 ? raw : raw.slice(0, bar)).trim();
  const label = bar < 0 ? null : raw.slice(bar + 1).trim() || null;
  const hash = head.indexOf("#");
  const target = (hash < 0 ? head : head.slice(0, hash)).trim();
  const anchor = hash < 0 ? null : head.slice(hash + 1).trim() || null;
  const colon = target.indexOf(":");
  const space = colon < 0 ? null : target.slice(0, colon).trim() || null;
  const rest = colon < 0 ? target : target.slice(colon + 1);
  const path = rest
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  return { raw, head, label, target, space, path, anchor };
}

function linkInner(target: string, link: Pick<ParsedWikilink, "anchor" | "label">): string {
  return `${target}${link.anchor ? `#${link.anchor}` : ""}${link.label !== null ? `|${link.label}` : ""}`;
}

/** New inner text with the title segment replaced; keeps any space prefix, path, anchor and label. */
export function renameLinkTarget(link: ParsedWikilink, newTitle: string): string {
  const path = link.path.length ? [...link.path.slice(0, -1), newTitle] : [newTitle];
  return linkInner(`${link.space ? `${link.space}:` : ""}${path.join("/")}`, link);
}

/** New inner text with `[[Title]]` turned into `[[Space:Title]]`; prefixed links are returned unchanged. */
export function prefixLinkSpace(link: ParsedWikilink, spaceName: string): string {
  if (link.space) return link.raw;
  return linkInner(`${spaceName}:${link.path.join("/")}`, link);
}

function visit(node: Nodes, fn: (n: Nodes) => boolean | void): void {
  if (fn(node) === false) return;
  const children = (node as { children?: Nodes[] }).children;
  if (children) for (const c of children) visit(c, fn);
}

/** Source spans where wikilinks are live: text nodes of a Markdown run (no code, no inline code, no HTML). */
function textRanges(full: string, start: number, end: number): [number, number][] {
  const out: [number, number][] = [];
  for (const node of parseMdast(full.slice(start, end)).children) {
    if (node.type === "code" || node.type === "html") continue;
    visit(node, (n) => {
      if (n.type === "code" || n.type === "inlineCode" || n.type === "html") return false;
      if (n.type === "text" && n.position?.start.offset !== undefined && n.position?.end.offset !== undefined) {
        out.push([start + n.position.start.offset, start + n.position.end.offset]);
      }
    });
  }
  return out;
}

/** Text components take markdown in the body; structured ones take YAML (plain strings, whole span). */
const TEXT_COMPONENTS = new Set(["callout", "checklist", "table"]);

/** Spans of the source that `rewriteWikilinks` may edit, in document order and non-overlapping. */
function linkRegions(items: ScanItem[], full: string): [number, number][] {
  const out: [number, number][] = [];
  for (const it of items) {
    if (it.kind === "markdown") out.push(...textRanges(full, it.start, it.end));
    else if (it.kind === "component") {
      if (!isComponentName(it.name) || it.name === "mermaid") continue;
      if (it.name === "columns") out.push(...linkRegions(it.children ?? [], full));
      else if (TEXT_COMPONENTS.has(it.name) && it.bodyEnd > it.bodyStart)
        out.push(...textRanges(full, it.bodyStart, it.bodyEnd));
      else if (it.bodyEnd > it.bodyStart) out.push([it.bodyStart, it.bodyEnd]);
    }
  }
  return out;
}

/**
 * Rewrite every wikilink in `markdown`: `replace` gets the inner text and returns the new inner
 * text, or `null` to leave the link alone. Code fences, mermaid sources and heading texts keep
 * their links untouched, matching what `parseNote` collects.
 */
export function rewriteWikilinks(markdown: string, replace: (inner: string) => string | null): string {
  const regions = linkRegions(scan(markdown), markdown);
  let out = "";
  let pos = 0;
  for (const [s, e] of regions) {
    if (s < pos) continue;
    const replaced = markdown.slice(s, e).replace(WIKILINK_RE, (whole, inner: string) => {
      const next = replace(inner);
      return next === null ? whole : `[[${next}]]`;
    });
    out += markdown.slice(pos, s) + replaced;
    pos = e;
  }
  return out + markdown.slice(pos);
}
