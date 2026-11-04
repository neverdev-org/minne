/**
 * Single point of contact with `@minne/core` (ESM; loaded through Node's
 * require(esm) from this CommonJS build). Everything content-related in the API
 * goes through these names so a core change is a one-file fix here.
 */
import {
  applyPatch,
  assignIds,
  chunkNote,
  parseNote,
  parseWikilink,
  prefixLinkSpace,
  renameLinkTarget,
  rewriteWikilinks,
  isValidId,
  PatchError,
  COMPONENT_GUIDE,
  COMPONENT_GUIDE_SUMMARY,
} from "@minne/core";
import type { Block, Chunk, NoteWikilink, OutlineItem, ParsedNote, ParsedWikilink, PatchOp } from "@minne/core";

export {
  applyPatch,
  assignIds,
  chunkNote,
  parseNote,
  parseWikilink,
  prefixLinkSpace,
  renameLinkTarget,
  rewriteWikilinks,
  isValidId,
  PatchError,
  COMPONENT_GUIDE,
  COMPONENT_GUIDE_SUMMARY,
};
export type { Block, Chunk, NoteWikilink, OutlineItem, ParsedNote, ParsedWikilink, PatchOp };
