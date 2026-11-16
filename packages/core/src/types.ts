// Shared types for @minne/core. These shapes are the contract in CLAUDE.md ("Content model").

import type { ParsedWikilink } from "./wikilinks.js";

export type Block =
  | { type: "heading"; id: string; depth: 1 | 2 | 3 | 4 | 5 | 6; text: string; raw: string }
  | { type: "markdown"; raw: string }
  | {
      type: "component";
      id: string;
      name: string;
      props: Record<string, unknown> | null;
      body: string;
      raw: string;
      error?: string;
      children?: Block[];
    };

export type HeadingBlock = Extract<Block, { type: "heading" }>;
export type MarkdownBlock = Extract<Block, { type: "markdown" }>;
export type ComponentBlock = Extract<Block, { type: "component" }>;

export interface OutlineItem {
  id: string;
  depth: number;
  text: string;
  /** Component ids that sit under this heading (until the next heading of the same or higher level). */
  blockIds: string[];
}

/** A wikilink found while parsing, with the block it lives in (null for plain prose). */
export interface NoteWikilink extends ParsedWikilink {
  blockId: string | null;
}

export interface ParsedNote {
  title: string | null;
  blocks: Block[];
  outline: OutlineItem[];
  links: NoteWikilink[];
  errors: { blockId: string; message: string }[];
  /** The note still parsed, but something was accepted leniently; tells a model what to write next time. */
  warnings: { blockId: string; message: string }[];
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

export type PatchErrorCode = "unknown_block" | "not_found" | "ambiguous" | "invalid";

export class PatchError extends Error {
  readonly code: PatchErrorCode;
  readonly opIndex: number | undefined;
  readonly blockId: string | undefined;
  constructor(code: PatchErrorCode, message: string, extra: { opIndex?: number; blockId?: string } = {}) {
    super(message);
    this.name = "PatchError";
    this.code = code;
    this.opIndex = extra.opIndex;
    this.blockId = extra.blockId;
  }
}

export interface AssignedId {
  id: string;
  kind: "heading" | "component";
  name?: string;
}

export interface RenamedId {
  from: string;
  to: string;
}

export interface AssignIdsResult {
  markdown: string;
  assigned: AssignedId[];
  renamed: RenamedId[];
}

export interface Chunk {
  blockId: string | null;
  ord: number;
  text: string;
}

export const ID_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;

export function isValidId(id: string): boolean {
  return ID_PATTERN.test(id);
}
