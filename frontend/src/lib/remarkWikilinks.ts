import { WIKILINK_RE, parseWikilink } from "@minne/core";

/**
 * Remark transformer: turns `[[Target|label]]` text into mdast links with a `wikilink:` URL,
 * which `Markdown.tsx` renders through the note's link map. Lives in the frontend only: the
 * server never renders Markdown. Links inside real links and code are left as written
 * (code nodes have no text children anyway).
 */
export const WIKILINK_HREF_PREFIX = "wikilink:";

interface LikeNode {
  type?: string;
  value?: string;
  url?: string;
  children?: LikeNode[];
}

function splitText(text: string): LikeNode[] {
  const out: LikeNode[] = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(WIKILINK_RE.source, "g"))) {
    const link = parseWikilink(m[1] ?? "");
    if (!link.target) continue;
    if (m.index! > last) out.push({ type: "text", value: text.slice(last, m.index) });
    out.push({
      type: "link",
      // Percent-encoded on purpose: hast percent-encodes any url it does not recognise, so an
      // already-encoded one arrives unchanged and `Markdown.tsx` can decode it back to the raw
      // link text before handing it to <WikiLink>.
      url: `${WIKILINK_HREF_PREFIX}${encodeURIComponent(link.raw)}`,
      children: [{ type: "text", value: link.label ?? link.target }],
    });
    last = m.index! + m[0].length;
  }
  if (last === 0) return [{ type: "text", value: text }];
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

function transform(node: LikeNode): void {
  if (!node.children) return;
  if (node.type === "link" || node.type === "code" || node.type === "inlineCode") return;
  const next: LikeNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && typeof child.value === "string" && child.value.includes("[["))
      next.push(...splitText(child.value));
    else next.push(child);
  }
  node.children = next;
  for (const child of next) transform(child);
}

/** remark plugin: `remarkPlugins={[remarkWikilinks]}`. */
export function remarkWikilinks() {
  return (tree: unknown) => {
    transform(tree as LikeNode);
  };
}
