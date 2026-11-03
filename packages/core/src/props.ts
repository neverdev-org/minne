// Docs helpers: a props table generated from a component's zod schema, and a variant
// builder that swaps one enum prop in an example. Reads zod v3 internals (`_def`) only
// through the small unwrap/typeOf below; no I/O.
import YAML from "yaml";
import { z } from "zod";
import { isTextComponent } from "./schemas.js";
import { serializeInfoString } from "./infostring.js";
import { scan, flattenItems } from "./scan.js";

export interface PropRow {
  name: string;
  /** Human-readable type; enum values are listed (`info | tip | ...`). */
  type: string;
  /** Present when the type is a fixed choice list (enums and literal unions). */
  enum?: string[];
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

function typeOf(schema: z.ZodTypeAny): { text: string; enumValues?: string[] } {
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
      return { text: JSON.stringify(def.value), enumValues: [String(def.value)] };
    case "ZodUnion": {
      const parts = (def.options as z.ZodTypeAny[]).map(typeOf);
      if (parts.every((p) => p.enumValues)) {
        const values = parts.flatMap((p) => p.enumValues!);
        return { text: values.join(" | "), enumValues: values };
      }
      // YAML scalar (string | number | boolean, stringified by a transform): document it as a string.
      if (parts.every((p) => p.text === "string" || p.text === "number" || p.text === "boolean")) return { text: "string" };
      return { text: parts.map((p) => p.text).join(" | ") };
    }
    case "ZodArray": {
      const el = typeOf(def.type as z.ZodTypeAny);
      return { text: /\s\|\s/.test(el.text) ? `(${el.text})[]` : `${el.text}[]` };
    }
    case "ZodObject": {
      const shape = (def.shape as () => Record<string, z.ZodTypeAny>)();
      const keys = Object.entries(shape).map(([k, v]) => `${k}${unwrap(v).required ? "" : "?"}`);
      return { text: `{${keys.join(", ")}}` };
    }
    case "ZodEffects":
      return typeOf(def.schema as z.ZodTypeAny);
    default:
      return { text: "value" };
  }
}

/** Rows for a docs table: one per top-level schema key, in schema order. */
export function propsTable(schema: z.ZodTypeAny): PropRow[] {
  const def = unwrap(schema).schema._def as Record<string, unknown>;
  if (def.typeName !== "ZodObject") return [];
  const shape = (def.shape as () => Record<string, z.ZodTypeAny>)();
  return Object.entries(shape).map(([name, prop]) => {
    const u = unwrap(prop);
    const t = typeOf(u.schema);
    const row: PropRow = { name, type: t.text, required: u.required };
    if (t.enumValues) row.enum = t.enumValues;
    if (u.description) row.description = u.description;
    if (u.defaultValue !== undefined) {
      row.default = typeof u.defaultValue === "string" ? u.defaultValue : JSON.stringify(u.defaultValue);
    }
    return row;
  });
}

/**
 * Copy of `markdown`'s first component fence with `prop` set to `value` — used for the
 * docs variant strips (tone, chart type, ...). Returns null when the component kind or
 * the example shape does not support the swap (e.g. a `columns` body is not YAML).
 */
export function variantExample(markdown: string, prop: string, value: string | number): string | null {
  const item = flattenItems(scan(markdown)).find((i) => i.kind === "component");
  if (!item || item.kind !== "component" || item.name === "columns") return null;
  const raw = markdown.slice(item.start, item.end);
  const nl = raw.indexOf("\n");
  if (nl < 0) return null;
  const fence = /^([ \t]{0,3})(`+|~+)/.exec(raw)?.[2];
  if (!fence) return null;
  const body = item.body.replace(/\s+$/, "");
  if (isTextComponent(item.name)) {
    const attrs: Record<string, string> = { ...item.info.attrs, [prop]: String(value) };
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
