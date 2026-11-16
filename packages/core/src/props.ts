// Docs helpers: a props table generated from a component's zod schema (nested fields
// included), and a variant builder that swaps one enum prop in an example. Reads zod v3
// internals (`_def`) only through the small unwrap/typeOf below; no I/O.
import YAML from "yaml";
import type { z } from "zod";
import { isTextComponent } from "./schemas.js";
import { serializeInfoString } from "./infostring.js";
import { scan, flattenItems } from "./scan.js";

export type EnumValue = string | number | boolean;

export interface PropRow {
  /** Path from the root: `tone`, `items`, `items[].status`. */
  name: string;
  /** Nesting depth (0 = top level); `items[].status` has depth 1. */
  depth: number;
  /** Human-readable type; enum values are listed (`info | tip | ...`). */
  type: string;
  /** Present when the type is a fixed choice list (enums and literal unions). */
  enum?: EnumValue[];
  required: boolean;
  description?: string;
  default?: string;
}

interface Unwrapped {
  schema: z.ZodTypeAny;
  required: boolean;
  description?: string;
  defaultValue?: unknown;
}

/** Peel optional/default/effects layers, keeping the description and default it was given. */
function unwrap(schema: z.ZodTypeAny): Unwrapped {
  let cur: z.ZodTypeAny = schema;
  let required = true;
  let description: string | undefined;
  let defaultValue: unknown;
  for (;;) {
    const def = cur._def as Record<string, unknown>;
    const desc = (cur as { description?: string }).description;
    if (desc && !description) description = desc;
    switch (def.typeName) {
      case "ZodOptional":
        required = false;
        cur = def.innerType as z.ZodTypeAny;
        continue;
      case "ZodNullable":
        cur = def.innerType as z.ZodTypeAny;
        continue;
      case "ZodDefault":
        required = false;
        defaultValue = (def.defaultValue as () => unknown)();
        cur = def.innerType as z.ZodTypeAny;
        continue;
      case "ZodEffects":
        // transforms and preprocess (e.g. the stat tone aliases): document the inner type
        cur = def.schema as z.ZodTypeAny;
        continue;
      default:
        return { schema: cur, required, description, defaultValue };
    }
  }
}

/** The object schema behind a value, plus the path infix its fields get. */
function nestedObject(schema: z.ZodTypeAny): { shape: z.ZodTypeAny; infix: string } | null {
  const unwrapped = unwrap(schema).schema;
  if (unwrapped._def.typeName === "ZodObject") return { shape: unwrapped, infix: "." };
  if (unwrapped._def.typeName === "ZodArray") {
    const el = unwrap(unwrapped._def.type as z.ZodTypeAny).schema;
    if (el._def.typeName === "ZodObject") return { shape: el, infix: "[]." };
  }
  return null;
}

const MAX_DEPTH = 3;

function typeOf(schema: z.ZodTypeAny): { text: string; enumValues?: EnumValue[] } {
  const def = schema._def as Record<string, any>;
  switch (def.typeName) {
    case "ZodString":
      return { text: "string" };
    case "ZodNumber":
      return { text: "number" };
    case "ZodBoolean":
      return { text: "boolean" };
    case "ZodEnum":
      return { text: def.values.join(" | "), enumValues: [...def.values] };
    case "ZodLiteral":
      // keep the literal's real type (2, not "2") so YAML variants stay unquoted
      return { text: JSON.stringify(def.value), enumValues: [def.value] };
    case "ZodUnion": {
      const parts = (def.options as z.ZodTypeAny[]).map(typeOf);
      if (parts.every((p) => p.enumValues)) {
        const values = parts.flatMap((p) => p.enumValues!);
        return { text: values.map(String).join(" | "), enumValues: values };
      }
      // YAML scalar (string | number | boolean, stringified by a transform): document it as a string.
      if (parts.every((p) => p.text === "string" || p.text === "number" || p.text === "boolean"))
        return { text: "string" };
      return { text: parts.map((p) => p.text).join(" | ") };
    }
    case "ZodArray": {
      const el = typeOf(def.type as z.ZodTypeAny);
      return { text: /\s\|\s/.test(el.text) ? `(${el.text})[]` : `${el.text}[]` };
    }
    case "ZodObject": {
      // inline form shows each field's type so enum values are never hidden behind `{...}`
      const shape = (def.shape as () => Record<string, z.ZodTypeAny>)();
      const keys = Object.entries(shape).map(([k, v]) => {
        const u = unwrap(v);
        const t = typeOf(u.schema);
        return `${k}${u.required ? "" : "?"}:${t.text.replaceAll(" | ", "|")}`;
      });
      return { text: `{${keys.join(", ")}}` };
    }
    case "ZodEffects":
      return typeOf(def.schema as z.ZodTypeAny);
    default:
      return { text: "value" };
  }
}

/**
 * Rows for a docs table: one per schema key, in schema order, plus one row per field of
 * every object (or array-of-object) value — named `items[].status` — so nested enums and
 * their descriptions come from the schema and cannot drift from a hand-written list.
 */
export function propsTable(schema: z.ZodTypeAny): PropRow[] {
  const rows: PropRow[] = [];
  const collect = (objectSchema: z.ZodTypeAny, prefix: string, depth: number) => {
    const def = unwrap(objectSchema).schema._def as Record<string, unknown>;
    if (def.typeName !== "ZodObject") return;
    const shape = (def.shape as () => Record<string, z.ZodTypeAny>)();
    for (const [key, prop] of Object.entries(shape)) {
      const u = unwrap(prop);
      const t = typeOf(u.schema);
      const name = `${prefix}${key}`;
      const row: PropRow = { name, depth, type: t.text, required: u.required };
      if (t.enumValues) row.enum = t.enumValues;
      if (u.description) row.description = u.description;
      if (u.defaultValue !== undefined) {
        row.default = typeof u.defaultValue === "string" ? u.defaultValue : JSON.stringify(u.defaultValue);
      }
      rows.push(row);
      const nested = depth < MAX_DEPTH ? nestedObject(prop) : null;
      if (nested) collect(nested.shape, `${name}${nested.infix}`, depth + 1);
    }
  };
  collect(schema, "", 0);
  return rows;
}

/** Root prop a (possibly nested) row name belongs to — for filtering derived props. */
export function rootProp(name: string): string {
  return name.split(/[.[]/)[0]!;
}

/**
 * Copy of `markdown`'s first component fence with top-level `prop` set to `value` — used
 * for the docs variant strips (tone, chart type, ...). Values keep their type: numbers
 * stay unquoted in YAML and info strings. Returns null when the swap does not apply
 * (nested paths like `items[].status`, or a `columns` body that is not YAML).
 */
export function variantExample(markdown: string, prop: string, value: EnumValue): string | null {
  if (prop.includes(".") || prop.includes("[")) return null;
  const item = flattenItems(scan(markdown)).find((i) => i.kind === "component");
  if (!item || item.kind !== "component" || item.name === "columns") return null;
  const raw = markdown.slice(item.start, item.end);
  const nl = raw.indexOf("\n");
  if (nl < 0) return null;
  const fence = /^([ \t]{0,3})(`+|~+)/.exec(raw)?.[2];
  if (!fence) return null;
  const body = item.body.replace(/\s+$/, "");
  if (isTextComponent(item.name)) {
    const attrs: Record<string, EnumValue> = { ...item.info.attrs, [prop]: value };
    return `${fence}${serializeInfoString(item.name, attrs)}\n${body}\n${fence}`;
  }
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = YAML.parse(item.body);
    if (parsed !== null && typeof parsed !== "object") return null;
    data = (parsed ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
  data[prop] = value;
  return `${fence}${item.name}\n${YAML.stringify(data).trimEnd()}\n${fence}`;
}
