/** Pure helpers for notes (unit-tested without a DB). */
import type { Block } from "./core";

/** Consecutive versions from the same thread within this window collapse into one row. */
export const VERSION_MERGE_WINDOW_MS = 10 * 60 * 1000;

export function shouldMergeVersions(
  previous: { threadId: string | null; createdAt: Date },
  next: { threadId: string | null; now: Date },
  windowMs = VERSION_MERGE_WINDOW_MS
): boolean {
  if (!previous.threadId || !next.threadId || previous.threadId !== next.threadId) return false;
  const age = next.now.getTime() - previous.createdAt.getTime();
  return age >= 0 && age <= windowMs;
}

/** `[[Title|alias]]` / `[[Title#Heading]]` → `Title`. */
export function normalizeWikilink(raw: string): string {
  return raw.split("|")[0].split("#")[0].trim();
}

/** Short plain-text preview: first prose paragraphs, no headings, no fenced blocks, no inline markup. */
export function snippetFromMarkdown(markdown: string, max = 200): string {
  // Line scanner rather than a regex: a lazy fence regex can pair a closing fence with the
  // next opening fence and leak YAML bodies into the preview.
  const lines: string[] = [];
  let fence: string | null = null;
  for (const raw of markdown.split("\n")) {
    const line = raw.trim();
    const open = /^(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && line === open[1]) fence = null;
      continue;
    }
    if (open) {
      fence = open[1];
      continue;
    }
    if (line && !line.startsWith("#")) lines.push(line);
  }
  const text = lines
    .join(" ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Flat map of block id → kind (`heading` or the component name), including nested columns. */
export function blockIdMap(blocks: Block[]): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.type === "heading") out[b.id] = "heading";
      else if (b.type === "component") {
        out[b.id] = b.name;
        if (b.children) walk(b.children);
      }
    }
  };
  walk(blocks);
  return out;
}

/** Ensure the markdown opens with an H1 when a title was supplied separately. */
export function ensureTitle(markdown: string, title: string | null | undefined, hasH1: boolean): string {
  const t = title?.trim();
  if (!t || hasH1) return markdown;
  return `# ${t}\n\n${markdown.replace(/^\s+/, "")}`;
}
