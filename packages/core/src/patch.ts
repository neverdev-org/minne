import { scan, type ScanItem, type ScanComponent, type ScanHeading } from "./scan.js";
import { listItemsOf } from "./parse.js";
import { assignIds } from "./ids.js";
import { PatchError, type AssignIdsResult, type PatchOp } from "./types.js";

interface Located {
  item: ScanHeading | ScanComponent;
  siblings: ScanItem[];
  /** Span of the container: the whole document, or the parent columns body. */
  containerStart: number;
  containerEnd: number;
}

function locate(items: ScanItem[], id: string, containerStart: number, containerEnd: number): Located | null {
  for (const item of items) {
    if (item.kind === "markdown") continue;
    if (item.id === id) return { item, siblings: items, containerStart, containerEnd };
    if (item.kind === "component" && item.children) {
      const hit = locate(item.children, id, item.bodyStart, item.bodyEnd);
      if (hit) return hit;
    }
  }
  return null;
}

function requireBlock(md: string, id: string, index: number): Located {
  if (typeof id !== "string" || !id)
    throw new PatchError("invalid", `op ${index}: block_id is required`, { opIndex: index });
  const hit = locate(scan(md), id, 0, md.length);
  if (!hit) {
    throw new PatchError(
      "unknown_block",
      `op ${index}: no block with id "${id}" (ids may have changed; re-read the note)`,
      {
        opIndex: index,
        blockId: id,
      },
    );
  }
  return hit;
}

function requireString(value: unknown, field: string, index: number): string {
  if (typeof value !== "string")
    throw new PatchError("invalid", `op ${index}: "${field}" must be a string`, { opIndex: index });
  return value;
}

/** Join two pieces of Markdown with exactly one blank line between non-empty parts. */
function joinBlocks(before: string, middle: string, after: string): string {
  const b = before.replace(/\n+$/, "");
  const a = after.replace(/^\n+/, "");
  const parts = [b, middle.trim(), a].filter((p) => p.length);
  return parts.join("\n\n");
}

function keepTrailingNewline(original: string, next: string): string {
  if (!next) return next;
  return original.endsWith("\n") || !original ? next.replace(/\n*$/, "\n") : next;
}

/**
 * Rewrite `[start, end)` inside the located block's container (the document, or a columns
 * body) so blank-line normalisation never leaks past the container's fences.
 */
function spliceIn(md: string, loc: Located, start: number, end: number, text: string): string {
  const { containerStart: cs, containerEnd: ce } = loc;
  const sub = md.slice(cs, ce);
  const next = joinBlocks(sub.slice(0, start - cs), text, sub.slice(end - cs));
  if (cs === 0 && ce === md.length) return keepTrailingNewline(md, next);
  return md.slice(0, cs) + next + md.slice(ce);
}

function applyOne(md: string, op: PatchOp, index: number): string {
  switch (op.op) {
    case "append": {
      const text = requireString(op.markdown, "markdown", index);
      return keepTrailingNewline(md, joinBlocks(md, text, ""));
    }
    case "replace_block": {
      const text = requireString(op.markdown, "markdown", index);
      const loc = requireBlock(md, op.block_id, index);
      return spliceIn(md, loc, loc.item.start, loc.item.end, text);
    }
    case "insert_after": {
      const text = requireString(op.markdown, "markdown", index);
      const loc = requireBlock(md, op.block_id, index);
      return spliceIn(md, loc, loc.item.end, loc.item.end, text);
    }
    case "insert_before": {
      const text = requireString(op.markdown, "markdown", index);
      const loc = requireBlock(md, op.block_id, index);
      return spliceIn(md, loc, loc.item.start, loc.item.start, text);
    }
    case "delete_block": {
      const loc = requireBlock(md, op.block_id, index);
      return spliceIn(md, loc, loc.item.start, loc.item.end, "");
    }
    case "replace_section": {
      const text = requireString(op.markdown, "markdown", index);
      const loc = requireBlock(md, op.heading_id, index);
      const { item, siblings, containerEnd } = loc;
      if (item.kind !== "heading") {
        throw new PatchError(
          "invalid",
          `op ${index}: block "${op.heading_id}" is a ${item.name} component, not a heading`,
          {
            opIndex: index,
            blockId: op.heading_id,
          },
        );
      }
      let sectionEnd = containerEnd;
      const pos = siblings.indexOf(item);
      for (const next of siblings.slice(pos + 1)) {
        if (next.kind === "heading" && next.depth <= item.depth) {
          sectionEnd = next.start;
          break;
        }
      }
      return spliceIn(md, loc, item.end, sectionEnd, text);
    }
    case "find_replace": {
      const find = requireString(op.find, "find", index);
      const replace = requireString(op.replace, "replace", index);
      if (!find) throw new PatchError("invalid", `op ${index}: "find" must not be empty`, { opIndex: index });
      const count = md.split(find).length - 1;
      if (count === 0)
        throw new PatchError("not_found", `op ${index}: text not found: ${JSON.stringify(find)}`, { opIndex: index });
      if (count > 1 && !op.all) {
        throw new PatchError(
          "ambiguous",
          `op ${index}: ${JSON.stringify(find)} occurs ${count} times; include more context or set all: true`,
          { opIndex: index },
        );
      }
      return op.all ? md.split(find).join(replace) : md.replace(find, () => replace);
    }
    case "set_title": {
      const title = requireString(op.title, "title", index).trim();
      if (!title) throw new PatchError("invalid", `op ${index}: title must not be empty`, { opIndex: index });
      const h1 = scan(md).find((it): it is ScanHeading => it.kind === "heading" && it.depth === 1);
      if (h1) {
        const line = `# ${title}` + (h1.id ? ` {#${h1.id}}` : "");
        return md.slice(0, h1.start) + line + md.slice(h1.end);
      }
      return keepTrailingNewline(md || "\n", joinBlocks("", `# ${title}`, md));
    }
    case "toggle_check": {
      const { item } = requireBlock(md, op.block_id, index);
      if (item.kind !== "component" || item.name !== "checklist") {
        throw new PatchError("invalid", `op ${index}: block "${op.block_id}" is not a checklist`, {
          opIndex: index,
          blockId: op.block_id,
        });
      }
      if (typeof op.index !== "number" || !Number.isInteger(op.index) || op.index < 0) {
        throw new PatchError("invalid", `op ${index}: "index" must be a non-negative integer`, { opIndex: index });
      }
      if (typeof op.checked !== "boolean")
        throw new PatchError("invalid", `op ${index}: "checked" must be a boolean`, { opIndex: index });
      const body = md.slice(item.bodyStart, item.bodyEnd);
      const entries = listItemsOf(body);
      const entry = entries[op.index];
      if (!entry) {
        throw new PatchError(
          "invalid",
          `op ${index}: checklist "${op.block_id}" has ${entries.length} item(s); index ${op.index} is out of range`,
          {
            opIndex: index,
            blockId: op.block_id,
          },
        );
      }
      const itemStart = entry.item.position?.start.offset;
      if (itemStart === undefined)
        throw new PatchError("invalid", `op ${index}: cannot locate item ${op.index}`, { opIndex: index });
      const m = /^([-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\]/.exec(body.slice(itemStart));
      if (!m) {
        throw new PatchError("invalid", `op ${index}: item ${op.index} of "${op.block_id}" has no checkbox`, {
          opIndex: index,
          blockId: op.block_id,
        });
      }
      const boxAt = item.bodyStart + itemStart + m[0].length - 2;
      return md.slice(0, boxAt) + (op.checked ? "x" : " ") + md.slice(boxAt + 1);
    }
    default:
      throw new PatchError("invalid", `op ${index}: unknown op "${String((op as { op?: unknown }).op)}"`, {
        opIndex: index,
      });
  }
}

/**
 * Apply patch operations sequentially (re-parsing between ops), then run `assignIds` so new
 * blocks get ids. Throws `PatchError` on a bad op; nothing is partially applied in that case.
 */
export function applyPatch(markdown: string, ops: PatchOp[]): AssignIdsResult {
  if (!Array.isArray(ops)) throw new PatchError("invalid", "ops must be an array");
  let md = markdown;
  ops.forEach((op, index) => {
    if (!op || typeof op !== "object")
      throw new PatchError("invalid", `op ${index}: must be an object`, { opIndex: index });
    md = applyOne(md, op, index);
  });
  return assignIds(md);
}
