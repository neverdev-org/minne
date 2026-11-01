import { scan, flattenItems, type ScanHeading, type ScanComponent } from "./scan.js";
import { ID_PREFIX, isComponentName, type ComponentName } from "./schemas.js";
import { isValidId, type AssignIdsResult, type AssignedId, type RenamedId } from "./types.js";

interface Edit {
  start: number;
  end: number;
  text: string;
}

function applyEdits(source: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = source;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

/**
 * Give every heading a trailing `{#hN}` and every component fence an `id=` (inserted right
 * after the name). Valid supplied ids are kept; duplicates and invalid ids are renamed to the
 * lowest free `<prefix><n>`. Everything else is preserved byte for byte. Idempotent.
 */
export function assignIds(markdown: string): AssignIdsResult {
  const items = flattenItems(scan(markdown));
  const used = new Set<string>();
  const pending: { item: ScanHeading | ScanComponent; from: string }[] = [];

  // Pass 1: reserve valid, unique ids (first occurrence wins).
  for (const item of items) {
    if (item.kind === "markdown") continue;
    const managed = item.kind === "heading" || isComponentName(item.name);
    if (isValidId(item.id) && !used.has(item.id)) {
      used.add(item.id);
      continue;
    }
    if (managed) pending.push({ item, from: item.id });
  }

  // Pass 2: assign the lowest unused number per prefix, in document order.
  const assigned: AssignedId[] = [];
  const renamed: RenamedId[] = [];
  const edits: Edit[] = [];
  for (const { item, from } of pending) {
    const prefix = item.kind === "heading" ? ID_PREFIX.heading : ID_PREFIX[item.name as ComponentName];
    let n = 1;
    while (used.has(`${prefix}${n}`)) n++;
    const id = `${prefix}${n}`;
    used.add(id);
    if (from) renamed.push({ from, to: id });
    else assigned.push(item.kind === "heading" ? { id, kind: "heading" } : { id, kind: "component", name: item.name });

    if (item.kind === "heading") {
      if (item.markerSpan) edits.push({ ...item.markerSpan, text: ` {#${id}}` });
      else edits.push({ start: item.insertAt, end: item.insertAt, text: ` {#${id}}` });
    } else if (item.kind === "component") {
      if (item.idSpan) edits.push({ ...item.idSpan, text: `id=${id}` });
      else edits.push({ start: item.nameEnd, end: item.nameEnd, text: ` id=${id}` });
    }
  }

  return { markdown: edits.length ? applyEdits(markdown, edits) : markdown, assigned, renamed };
}
