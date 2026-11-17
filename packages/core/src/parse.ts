import YAML from "yaml";
import { toString as mdToString } from "mdast-util-to-string";
import type { RootContent, ListItem, Table, Nodes } from "mdast";
import { parseMdast, scan, type ScanItem, type ScanComponent } from "./scan.js";
import { isComponentName, isTextComponent, textScalarProps, validateComponent, COMPONENT_NAMES } from "./schemas.js";
import { buildOutline } from "./outline.js";
import { WIKILINK_RE, parseWikilink } from "./wikilinks.js";
import type { Block, NoteWikilink, ParsedNote } from "./types.js";

export interface ChecklistItem {
  text: string;
  checked: boolean;
}

/** Walk a mdast tree depth-first. Returning false from `fn` skips the node's children. */
function visit(node: Nodes, fn: (n: Nodes) => boolean | void): void {
  if (fn(node) === false) return;
  const children = (node as { children?: Nodes[] }).children;
  if (children) for (const c of children) visit(c, fn);
}

type LinkMap = Map<string, NoteWikilink>;

function addLink(inner: string, blockId: string | null, into: LinkMap): void {
  const link = parseWikilink(inner);
  if (!link.target) return;
  const key = `${blockId ?? ""}\u0000${link.raw}`;
  if (!into.has(key)) into.set(key, { ...link, blockId });
}

/** Wikilinks from text nodes only (not code, inline code or raw HTML). */
function collectFromNodes(nodes: Nodes[], blockId: string | null, into: LinkMap): void {
  for (const node of nodes) {
    visit(node, (n) => {
      if (n.type === "code" || n.type === "inlineCode" || n.type === "html") return false;
      if (n.type === "text") {
        for (const m of n.value.matchAll(WIKILINK_RE)) addLink(m[1]!, blockId, into);
      }
    });
  }
}

/** Wikilinks in any string value of parsed component props (YAML fields: notes, bodies, titles). */
function collectFromValues(value: unknown, blockId: string | null, into: LinkMap, seen = new Set<unknown>()): void {
  if (typeof value === "string") {
    for (const m of value.matchAll(WIKILINK_RE)) addLink(m[1]!, blockId, into);
    return;
  }
  if (Array.isArray(value)) for (const v of value) collectFromValues(v, blockId, into, seen);
  else if (value && typeof value === "object") {
    if (seen.has(value)) return;
    seen.add(value);
    for (const v of Object.values(value)) collectFromValues(v, blockId, into, seen);
  }
}

/** Task items of a GFM task list, depth-first. Items without a checkbox have `checked: null`. */
export function listItemsOf(body: string): { item: ListItem; text: string; checked: boolean | null }[] {
  const root = parseMdast(body);
  const out: { item: ListItem; text: string; checked: boolean | null }[] = [];
  visit(root, (n) => {
    if (n.type === "listItem") {
      const para = n.children.find((c) => c.type === "paragraph");
      const text = (para ? mdToString(para) : mdToString(n)).trim();
      out.push({ item: n, text, checked: n.checked ?? null });
    }
  });
  return out;
}

function parseChecklist(body: string): { items?: ChecklistItem[]; error?: string } {
  const entries = listItemsOf(body);
  if (!entries.length) return { error: "body must be a GFM task list (`- [ ] item` / `- [x] item`)" };
  const items: ChecklistItem[] = [];
  for (const [i, e] of entries.entries()) {
    if (e.checked === null)
      return { error: `item ${i} ("${e.text.slice(0, 40)}") is not a task item: start it with \`- [ ]\` or \`- [x]\`` };
    items.push({ text: e.text, checked: e.checked });
  }
  return { items };
}

function cellRaw(
  body: string,
  cell: { children: Nodes[]; position?: { start: { offset?: number }; end: { offset?: number } } },
): string {
  const first = cell.children[0];
  const last = cell.children[cell.children.length - 1];
  const s = first?.position?.start.offset;
  const e = last?.position?.end.offset;
  if (s === undefined || e === undefined) return "";
  return body.slice(s, e).trim();
}

function parseTable(body: string): { header?: string[]; rows?: string[][]; error?: string } {
  const root = parseMdast(body);
  const table = root.children.find((n): n is Table => n.type === "table");
  if (!table) return { error: "body must be a GFM table (`| a | b |` header, `|---|---|` separator, rows)" };
  const [head, ...rest] = table.children;
  const header = head ? head.children.map((c) => cellRaw(body, c)) : [];
  const rows = rest.map((r) => r.children.map((c) => cellRaw(body, c)));
  return { header, rows };
}

/** Info-string scalars for structured components: numbers and booleans are coerced. */
function coerceScalar(value: string): unknown {
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}

function infoProps(item: ScanComponent, coerce: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item.info.attrs)) {
    if (k === "id") continue;
    out[k] = coerce ? coerceScalar(v) : v;
  }
  return out;
}

function parseYamlBody(body: string): { data?: Record<string, unknown>; error?: string } {
  if (!body.trim()) return { data: {} };
  let data: unknown;
  try {
    const doc = YAML.parseDocument(body, { prettyErrors: false });
    if (doc.errors.length) throw doc.errors[0];
    // Keep explicitly signed numbers (`delta: +3`) as the text the author wrote.
    YAML.visit(doc, {
      Scalar(_, node) {
        if (typeof node.value === "number" && typeof node.source === "string" && node.source.startsWith("+")) {
          node.value = node.source;
        }
      },
    });
    data = doc.toJS();
  } catch (err) {
    return { error: `invalid YAML: ${(err as Error).message.split("\n")[0]}` };
  }
  if (data === null || data === undefined) return { data: {} };
  if (typeof data !== "object" || Array.isArray(data))
    return { error: "body must be a YAML mapping (key: value lines)" };
  return { data: data as Record<string, unknown> };
}

interface Ctx {
  full: string;
  errors: ParsedNote["errors"];
  warnings: ParsedNote["warnings"];
  links: LinkMap;
}

const PROP_LINE = /^\s*([A-Za-z][\w-]*)\s*(?:=|:)\s*(.*?)\s*$/;

/**
 * Lenient props for text components: a model that has just written a YAML component tends to
 * put `tone: tip` or `tone="tip"` on the first body lines of a callout too. Those lines are
 * valid prose to the parser, so the callout would render with them as text. When the info
 * string carries no such prop, leading lines naming a prop the component actually has are
 * lifted into the props and dropped from the body; the caller reports what moved.
 */
function liftBodyProps(name: string, body: string, props: Record<string, unknown>): { body: string; lifted: string[] } {
  const keys = textScalarProps(name);
  if (keys.length === 0) return { body, lifted: [] };
  const lines = body.split("\n");
  const lifted: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = PROP_LINE.exec(lines[i]);
    if (!m) break;
    const key = m[1];
    let value = m[2];
    if (!keys.includes(key) || key in props || !value) break;
    if (value.length >= 2 && /^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    props[key] = value;
    lifted.push(key);
    i++;
  }
  if (lifted.length === 0) return { body, lifted };
  while (i < lines.length && !lines[i].trim()) i++;
  return { body: lines.slice(i).join("\n"), lifted };
}

function quoteValue(v: unknown): string {
  const str = String(v);
  return /[\s"]/.test(str) ? `"${str.replace(/"/g, '\\"')}"` : str;
}

function componentBlock(item: ScanComponent, ctx: Ctx, insideColumns: boolean): Block {
  const raw = ctx.full.slice(item.start, item.end);
  const base = { type: "component" as const, id: item.id, name: item.name, body: item.body, raw };
  const fail = (error: string, extra: Partial<Block> = {}): Block => {
    ctx.errors.push({ blockId: item.id, message: error });
    return { ...base, props: null, error, ...extra } as Block;
  };
  const name = item.name;
  if (!isComponentName(name)) {
    return fail(`unknown component "${name}" (known: ${COMPONENT_NAMES.join(", ")})`);
  }

  let props: Record<string, unknown>;
  let children: Block[] | undefined;
  let body = item.body;
  if (name === "columns") {
    if (insideColumns) return fail("columns cannot contain columns");
    props = infoProps(item, true);
    children = (item.children ?? []).map((c) => toBlock(c, ctx, true));
  } else if (isTextComponent(name)) {
    props = infoProps(item, false);
    const lift = liftBodyProps(name, body, props);
    if (lift.lifted.length > 0) {
      body = lift.body;
      const example = lift.lifted.map((k) => `${k}=${quoteValue(props[k])}`).join(" ");
      ctx.warnings.push({
        blockId: item.id,
        message: `${name}: ${lift.lifted.join(", ")} written in the body; moved to the info string this time. Write \`\`\`${name} ${example} on the fence line.`,
      });
    }
    if (name === "checklist") {
      const r = parseChecklist(item.body);
      if (r.error) return fail(`checklist: ${r.error}`);
      props.items = r.items;
    } else if (name === "table") {
      const r = parseTable(item.body);
      if (r.error) return fail(`table: ${r.error}`);
      props.header = r.header;
      props.rows = r.rows;
    } else if (name === "mermaid") {
      if (!item.body.trim()) return fail("mermaid: body must contain mermaid source");
    }
  } else {
    const r = parseYamlBody(item.body);
    if (r.error) return fail(`${name}: ${r.error}`);
    props = { ...infoProps(item, true), ...r.data };
  }

  const v = validateComponent(name, props);
  if (!v.ok) {
    // `title=Two words` splits into title=Two plus a bare word; name the likely cause.
    const stray = item.info.tokens.some((t) => t.bare && t.key !== "");
    const hint = stray && /unknown key/.test(v.error) ? ' (a value with spaces needs quotes: title="Two words")' : "";
    return fail(v.error + hint, children ? { children } : {});
  }
  // Links in valid components: markdown bodies (not mermaid, that is code) and YAML string fields.
  if (isTextComponent(name) && name !== "mermaid")
    collectFromNodes(parseMdast(body).children, item.id || null, ctx.links);
  else if (!isTextComponent(name) && name !== "columns") collectFromValues(v.props, item.id || null, ctx.links);
  const block: Block = { ...base, body, props: v.props };
  if (children) block.children = children;
  return block;
}

function toBlock(item: ScanItem, ctx: Ctx, insideColumns = false): Block {
  switch (item.kind) {
    case "heading":
      return {
        type: "heading",
        id: item.id,
        depth: item.depth,
        text: item.text,
        raw: ctx.full.slice(item.start, item.end),
      };
    case "markdown":
      collectFromNodes(item.nodes as RootContent[], null, ctx.links);
      return { type: "markdown", raw: ctx.full.slice(item.start, item.end) };
    case "component":
      return componentBlock(item, ctx, insideColumns);
  }
}

/** Parse a note into blocks. Usually called on Markdown that already went through `assignIds`. */
export function parseNote(markdown: string): ParsedNote {
  const ctx: Ctx = { full: markdown, errors: [], warnings: [], links: new Map() };
  const blocks = scan(markdown).map((it) => toBlock(it, ctx));
  const h1 = blocks.find((b) => b.type === "heading" && b.depth === 1);
  return {
    title: h1 && h1.type === "heading" ? h1.text : null,
    blocks,
    outline: buildOutline(blocks),
    links: [...ctx.links.values()],
    errors: ctx.errors,
    warnings: ctx.warnings,
  };
}
