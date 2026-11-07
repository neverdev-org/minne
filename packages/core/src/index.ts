// @minne/core — domain core. See CLAUDE.md "Content model". Pure functions, no I/O.
export type {
  Block,
  HeadingBlock,
  MarkdownBlock,
  ComponentBlock,
  ParsedNote,
  NoteWikilink,
  OutlineItem,
  PatchOp,
  PatchErrorCode,
  AssignedId,
  RenamedId,
  AssignIdsResult,
  Chunk,
} from "./types.js";
export { PatchError, ID_PATTERN, isValidId } from "./types.js";

export {
  COMPONENT_NAMES,
  TEXT_COMPONENTS,
  TONES,
  STAT_TONES,
  STAT_TONE_ALIASES,
  statToneSchema,
  ID_PREFIX,
  COMPONENT_SCHEMAS,
  COMPONENT_META,
  isComponentName,
  isTextComponent,
  validateComponent,
  calloutSchema,
  checklistSchema,
  tableSchema,
  mermaidSchema,
  decisionSchema,
  timelineSchema,
  cardsSchema,
  statsSchema,
  chartSchema,
  columnsSchema,
} from "./schemas.js";
export type { ComponentName, ValidationResult, ComponentMeta } from "./schemas.js";
export { propsTable, variantExample, rootProp } from "./props.js";
export type { PropRow, EnumValue } from "./props.js";

export { parseInfoString, serializeInfoString } from "./infostring.js";
export type { ParsedInfoString, InfoToken, InfoValue } from "./infostring.js";

export { parseNote } from "./parse.js";
export type { ChecklistItem } from "./parse.js";
export { WIKILINK_RE, parseWikilink, renameLinkTarget, prefixLinkSpace, rewriteWikilinks } from "./wikilinks.js";
export type { ParsedWikilink } from "./wikilinks.js";
export { buildOutline, componentIds } from "./outline.js";
export { assignIds } from "./ids.js";
export { applyPatch } from "./patch.js";
export { chunkNote, toPlainText, markdownToText, splitText, CHUNK_TARGET } from "./chunk.js";
export { COMPONENT_GUIDE, COMPONENT_GUIDE_SUMMARY } from "./guide.js";

export const CORE_VERSION = "0.1.0";
