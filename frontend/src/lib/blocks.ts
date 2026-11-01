/**
 * Parsed shape shared between API and web, mirrored from CLAUDE.md.
 * Defined locally so the web builds while `@minne/core` is still landing;
 * the shapes are identical to the ones exported by the core package.
 */

export type HeadingBlock = {
  type: "heading";
  id: string;
  depth: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  raw: string;
};

export type MarkdownBlock = { type: "markdown"; raw: string };

export type ComponentBlock = {
  type: "component";
  id: string;
  name: string;
  props: Record<string, unknown> | null;
  body: string;
  raw: string;
  error?: string;
  children?: Block[];
};

export type Block = HeadingBlock | MarkdownBlock | ComponentBlock;

export interface OutlineItem {
  id: string;
  depth: number;
  text: string;
  blockIds: string[];
}

export interface ParsedNote {
  title: string | null;
  blocks: Block[];
  outline: OutlineItem[];
  wikilinks: string[];
  errors: { blockId: string; message: string }[];
}

export type PatchOp =
  | { op: "append"; markdown: string }
  | { op: "replace_block"; block_id: string; markdown: string }
  | { op: "insert_after"; block_id: string; markdown: string }
  | { op: "insert_before"; block_id: string; markdown: string }
  | { op: "delete_block"; block_id: string }
  | { op: "replace_section"; heading_id: string; markdown: string }
  | { op: "find_replace"; find: string; replace: string; all?: boolean }
  | { op: "set_title"; title: string }
  | { op: "toggle_check"; block_id: string; index: number; checked: boolean };

/* ---- component prop shapes (what the renderer expects after validation) ---- */

export type Tone = "info" | "tip" | "warning" | "danger" | "note";

export interface CalloutProps {
  tone?: Tone;
  title?: string;
}

export interface ChecklistItem {
  text: string;
  checked: boolean;
}
export interface ChecklistProps {
  items?: ChecklistItem[];
}

export interface TableProps {
  header?: string[];
  rows?: string[][];
}

export interface DecisionOption {
  id?: string;
  label: string;
  note?: string;
}
export interface DecisionProps {
  question?: string;
  options?: DecisionOption[];
  chosen?: string;
  rationale?: string;
}

export interface TimelineItem {
  date?: string;
  title: string;
  body?: string;
  status?: "done" | "current" | "upcoming";
}
export interface TimelineProps {
  items?: TimelineItem[];
}

export interface CardItem {
  title: string;
  body?: string;
  tone?: Tone;
}
export interface CardsProps {
  columns?: 2 | 3;
  items?: CardItem[];
}

export interface StatItem {
  label: string;
  value: string | number;
  delta?: string | number;
  tone?: Tone | "positive" | "negative" | "neutral";
}
export interface StatsProps {
  items?: StatItem[];
}

export interface ChartSeries {
  name: string;
  data: number[];
}
export interface ChartProps {
  type?: "bar" | "line" | "area" | "pie";
  x?: string[];
  series?: ChartSeries[];
  title?: string;
}

export interface ColumnsProps {
  count?: 2 | 3;
}
