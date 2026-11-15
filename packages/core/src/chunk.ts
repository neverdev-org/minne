import { toString as mdToString } from "mdast-util-to-string";
import type { Nodes } from "mdast";
import { parseMdast } from "./scan.js";
import type { Block, Chunk, ParsedNote } from "./types.js";

export const CHUNK_TARGET = 1200;

/** Flatten Markdown to plain text: one line per paragraph/list item, no inline markup. */
export function markdownToText(markdown: string): string {
  const root = parseMdast(markdown);
  const lines: string[] = [];
  const walk = (node: Nodes, prefix = "") => {
    switch (node.type) {
      case "root":
      case "blockquote":
      case "footnoteDefinition":
        for (const c of node.children) walk(c, prefix);
        return;
      case "list":
        for (const c of node.children) walk(c, prefix);
        return;
      case "listItem": {
        const box = node.checked === true ? "[x] " : node.checked === false ? "[ ] " : "";
        let first = true;
        for (const c of node.children) {
          if (c.type === "list") walk(c, `${prefix}  `);
          else {
            lines.push(`${prefix}${first ? `- ${box}` : "  "}${mdToString(c).trim()}`);
            first = false;
          }
        }
        return;
      }
      case "table":
        for (const row of node.children) lines.push(prefix + row.children.map((c) => mdToString(c).trim()).join(" | "));
        return;
      case "code":
        lines.push(...node.value.split("\n").map((l) => prefix + l));
        return;
      case "thematicBreak":
      case "definition":
      case "yaml":
        return;
      case "html":
        return; // never rendered; keep it out of search text
      default: {
        const text = mdToString(node)
          .replace(/\s*\{#[^}\s]*\}\s*$/, "")
          .trim();
        if (text) lines.push(prefix + text);
      }
    }
  };
  walk(root);
  return lines.join("\n").trim();
}

function s(v: unknown): string {
  return v === undefined || v === null ? "" : String(v);
}

function componentText(block: Extract<Block, { type: "component" }>): string {
  const p = block.props;
  if (!p || block.error) return block.body.trim();
  const items = Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : [];
  switch (block.name) {
    case "callout":
      return [s(p.title), markdownToText(block.body)].filter(Boolean).join("\n");
    case "checklist":
      return items.map((i) => `[${i.checked ? "x" : " "}] ${s(i.text)}`).join("\n");
    case "table": {
      const header = (p.header as string[]) ?? [];
      const rows = (p.rows as string[][]) ?? [];
      return [header, ...rows].map((r) => r.join(" | ")).join("\n");
    }
    case "mermaid":
      return block.body.trim();
    case "decision": {
      const options = (p.options as Record<string, unknown>[]) ?? [];
      const chosen = options.find((o) => o.id === p.chosen) ?? options.find((o) => o.label === p.chosen);
      const lines = [s(p.question)];
      for (const o of options) lines.push(`- ${s(o.label)}${o.note ? ` — ${s(o.note)}` : ""}`);
      if (chosen) lines.push(`Chosen: ${s(chosen.label)}`);
      if (p.rationale) lines.push(s(p.rationale));
      return lines.join("\n");
    }
    case "timeline":
      return items
        .map((i) =>
          [
            i.date ? `${s(i.date)}:` : "",
            s(i.title),
            i.body ? `— ${s(i.body)}` : "",
            i.status ? `(${s(i.status)})` : "",
          ]
            .filter(Boolean)
            .join(" "),
        )
        .join("\n");
    case "cards":
      return items.map((i) => (i.body ? `${s(i.title)}: ${s(i.body)}` : s(i.title))).join("\n");
    case "stats":
      return items.map((i) => `${s(i.label)} ${s(i.value)}${i.delta ? ` (${s(i.delta)})` : ""}`).join("\n");
    case "chart": {
      const series = (p.series as Record<string, unknown>[]) ?? [];
      return [
        s(p.title),
        `${s(p.type)} chart: ${series.map((x) => s(x.name)).join(", ")}`,
        `x: ${((p.x as string[]) ?? []).join(", ")}`,
      ]
        .filter(Boolean)
        .join("\n");
    }
    case "columns":
      return (block.children ?? []).map(toPlainText).filter(Boolean).join("\n");
    default:
      return block.body.trim();
  }
}

/** Plain-text rendering of a block, used for search chunks and snippets. */
export function toPlainText(block: Block): string {
  switch (block.type) {
    case "heading":
      return block.text;
    case "markdown":
      return markdownToText(block.raw);
    case "component":
      return componentText(block);
  }
}

/** Split text over `limit` characters at paragraph, then line, then hard boundaries. */
export function splitText(text: string, limit = CHUNK_TARGET): string[] {
  if (text.length <= limit) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n\n", limit);
    if (cut < limit / 3) cut = rest.lastIndexOf("\n", limit);
    if (cut < limit / 3) cut = rest.lastIndexOf(" ", limit);
    if (cut < limit / 3) cut = limit;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

/**
 * Search chunks in document order: the prose of a heading section (heading text as the first
 * line; split again where a component interrupts it) and one chunk per component. Long chunks
 * are split. `blockId` is the heading or component id (null for prose before the first heading).
 */
export function chunkNote(parsed: ParsedNote): Chunk[] {
  const chunks: Chunk[] = [];
  let ord = 0;
  const push = (blockId: string | null, text: string) => {
    for (const piece of splitText(text.trim())) {
      if (piece) chunks.push({ blockId, ord: ord++, text: piece });
    }
  };

  let sectionId: string | null = null;
  let prose: string[] = [];
  const flush = () => {
    if (prose.length) push(sectionId, prose.join("\n"));
    prose = [];
  };

  const walk = (blocks: Block[]) => {
    for (const block of blocks) {
      if (block.type === "heading") {
        flush();
        sectionId = block.id || null;
        prose.push(block.text);
      } else if (block.type === "markdown") {
        const text = markdownToText(block.raw);
        if (text) prose.push(text);
      } else if (block.name === "columns" && block.children) {
        // The columns block itself is layout; its children chunk on their own.
        walk(block.children);
      } else {
        // Keep chunks in document order: prose before this component is emitted first.
        flush();
        const text = componentText(block);
        if (text) push(block.id || null, text);
      }
    }
  };
  walk(parsed.blocks);
  flush();
  return chunks;
}
