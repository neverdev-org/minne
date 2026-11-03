/**
 * Block types come from `@minne/core` (the same parser the API runs), so the web
 * and the server can never disagree about the shape. The prop interfaces below are
 * what the renderer expects after validation and have no counterpart in core.
 */
export type { Block, HeadingBlock, MarkdownBlock, ComponentBlock, OutlineItem, ParsedNote, PatchOp } from "@minne/core";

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
  tone?: Tone | "good" | "bad" | "neutral" | "positive" | "negative";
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
