import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Op, QueryTypes, Sequelize, Transaction } from "sequelize";
import { applyPatch as applyUnifiedPatch, createPatch, parsePatch, reversePatch } from "diff";
import type { AuthUser } from "../auth/auth-user";
import { SpacesService } from "../spaces/spaces.service";
import { ThreadResolution, ThreadsService, decodeCursor } from "../threads/threads.service";
import { EmbeddingQueue } from "../embeddings/embedding-queue";
import {
  applyPatch,
  assignIds,
  chunkNote,
  parseNote,
  parseWikilink,
  PatchError,
  prefixLinkSpace,
  rewriteWikilinks,
} from "./core";
import type { Block, OutlineItem, ParsedNote, PatchOp } from "./core";
import { Chunk } from "./chunk.model";
import { Note } from "./note.model";
import { NoteLink } from "./note-link.model";
import { NoteVersion } from "./note-version.model";
import { ensureTitle, shouldMergeVersions, snippetFromMarkdown } from "./note-helpers";
import {
  LinkQueries,
  LinkReason,
  groupRawTargets,
  linkContext,
  linkVisible,
  renameTransform,
  resolveAnchorInBlocks,
  resolveWikilinkTarget,
} from "./wikilinks";
import { PatchOpsSchema, describeZodError } from "./patch-op.schema";
import { MoveError, planMove, type MovePlan } from "./move-plan";
import { resolvePlacement, type Placement } from "./parent-ref";

export interface NoteRef {
  id: string;
  title: string;
}

/** What write results tell the model about the note's links (MCP `links`). */
export interface LinkReport {
  resolved: number;
  unresolved: { raw: string; reason: LinkReason; candidates?: string[] }[];
}

/** One outgoing wikilink row of a note. `visible` false when the target space is private to others. */
export interface NoteLinkDto {
  rawTarget: string;
  label: string | null;
  /** Current title of the resolved target; null when unresolved or hidden. */
  title: string | null;
  noteId: string | null;
  /** Block the `#anchor` resolved to in the target note. */
  blockId: string | null;
  reason: LinkReason | null;
  visible: boolean;
}

/** One incoming link: the linking note, where the link sits and the text around it. */
export interface NoteBacklinkDto {
  noteId: string;
  title: string;
  /** Block of the linking note that holds the link ("" for prose). */
  blockId: string;
  rawTarget: string;
  context: string;
}

export interface NoteSummaryDto {
  id: string;
  spaceId: string;
  title: string;
  parentId: string | null;
  position: number;
  version: number;
  updatedAt: string;
  updatedByClient: string;
  snippet: string;
}

export interface NoteDto {
  id: string;
  spaceId: string;
  parentId: string | null;
  position: number;
  title: string;
  markdown: string;
  blocks: Block[];
  outline: OutlineItem[];
  version: number;
  backlinks: NoteBacklinkDto[];
  backlinksTotal: number;
  links: NoteLinkDto[];
  linksTotal: number;
  breadcrumbs: NoteRef[];
  children: { id: string; title: string; updatedAt: string }[];
  createdAt: string;
  updatedAt: string;
  updatedByClient: string;
}

export interface NoteTreeNode {
  id: string;
  title: string;
  parentId: string | null;
  position: number;
  updatedAt: string;
  children: NoteTreeNode[];
}

export interface MoveResult {
  note: NoteDto;
  moved: string[];
  fromSpace: string;
  toSpace: string;
  collisions: { title: string; siblingId: string }[];
  warnings: string[];
}

export interface NoteVersionDto {
  id: string;
  noteId: string;
  version: number;
  baseVersion: number;
  diff: string;
  clientId: string;
  threadId: string | null;
  userId: string | null;
  createdAt: string;
}

export interface WriteResult {
  note: Note;
  parsed: ParsedNote;
  thread: ThreadResolution;
  /** How the note's own wikilinks resolved on this write. */
  links: LinkReport;
}

export interface StaleVersionPayload {
  error: "stale_version";
  message: string;
  version: number;
  markdown: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Links/backlinks listed per note read (web panels and MCP); counts are returned alongside. */
const LINK_CAP = 20;

/** Notes per pass of the one-off link backfill (see onApplicationBootstrap). */
const LINK_BACKFILL_BATCH = 50;

@Injectable()
export class NotesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotesService.name);

  constructor(
    @InjectModel(Note) private readonly notes: typeof Note,
    @InjectModel(NoteLink) private readonly links: typeof NoteLink,
    @InjectModel(NoteVersion) private readonly versionRows: typeof NoteVersion,
    @InjectModel(Chunk) private readonly chunks: typeof Chunk,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly spacesService: SpacesService,
    private readonly threadsService: ThreadsService,
    private readonly embeddingQueue: EmbeddingQueue,
  ) {}

  // ---------------------------------------------------------------- writes

  async create(
    spaceId: string,
    user: AuthUser,
    input: { title?: string | null; markdown: string; parentId?: string | null; thread?: string | null },
  ): Promise<WriteResult> {
    await this.spacesService.assertAccess(spaceId, user.id, true);
    const parentId = input.parentId ? (await this.requireParent(spaceId, input.parentId)).id : null;

    const first = parseNote(input.markdown ?? "");
    const withTitle = ensureTitle(input.markdown ?? "", input.title, first.title !== null);
    const { markdown } = assignIds(withTitle);
    const parsed = parseNote(markdown);
    const title = (parsed.title ?? input.title ?? "Untitled").trim() || "Untitled";

    const result = await this.sequelize.transaction(async (transaction) => {
      const thread = await this.threadsService.resolve(user, spaceId, input.thread, transaction);
      const position = await this.nextPosition(spaceId, parentId, transaction);
      const note = await this.notes.create(
        {
          spaceId,
          parentId,
          position,
          title,
          markdown,
          blocks: parsed.blocks,
          outline: parsed.outline,
          version: 1,
          createdBy: user.id,
          updatedBy: user.id,
          updatedByClient: user.clientId,
        },
        { transaction },
      );
      // A new title can resolve dangling links elsewhere: re-resolve them in this pass.
      const links = await this.index(note, parsed, transaction, user, await this.spaceRow(spaceId));
      await this.recordVersion(note, "", markdown, 0, thread, user, transaction);
      await this.threadsService.touch(thread.thread, note.id, "created", transaction);
      return { note, thread, links };
    });
    this.embeddingQueue.enqueue(result.note.id);
    return { ...result, parsed };
  }

  /**
   * A note written by Minne itself (onboarding): no thread, no access check (the caller
   * owns the space), provenance `system: <reason>` like rename/move rewrites. Links are
   * resolved, and dangling links elsewhere in the space are re-pointed, as on `create`.
   */
  async createSystemNote(
    spaceId: string,
    userId: string,
    input: { markdown: string; parentId?: string | null },
    provenance: string,
  ): Promise<Note> {
    const { markdown } = assignIds(input.markdown);
    const parsed = parseNote(markdown);
    const title = (parsed.title ?? "Untitled").trim() || "Untitled";
    const writer: AuthUser = {
      id: userId,
      username: "",
      clientId: provenance,
      clientName: "Minne",
      tokenKind: "session",
    };
    const note = await this.sequelize.transaction(async (transaction) => {
      const parentId = input.parentId ?? null;
      const position = await this.nextPosition(spaceId, parentId, transaction);
      const created = await this.notes.create(
        {
          spaceId,
          parentId,
          position,
          title,
          markdown,
          blocks: parsed.blocks,
          outline: parsed.outline,
          version: 1,
          createdBy: userId,
          updatedBy: userId,
          updatedByClient: provenance,
        },
        { transaction },
      );
      await this.index(created, parsed, transaction, writer, await this.spaceRow(spaceId));
      await this.recordSystemVersion(created, "", markdown, 0, provenance, transaction);
      return created;
    });
    this.embeddingQueue.enqueue(note.id);
    return note;
  }

  async patch(
    noteId: string,
    user: AuthUser,
    input: { version: number; ops: unknown; thread?: string | null },
  ): Promise<WriteResult> {
    const parsedOps = PatchOpsSchema.safeParse(input.ops);
    if (!parsedOps.success) {
      throw new BadRequestException(`Invalid ops: ${describeZodError(parsedOps.error)}`);
    }
    return this.write(noteId, user, input.version, input.thread, (current) => {
      try {
        return applyPatch(current, parsedOps.data as PatchOp[]).markdown;
      } catch (err) {
        if (err instanceof PatchError) {
          throw new BadRequestException({
            error: "patch_failed",
            code: err.code,
            opIndex: err.opIndex ?? null,
            blockId: err.blockId ?? null,
            message: err.message,
          });
        }
        throw err;
      }
    });
  }

  /** Whole-text save from the web editor. */
  async replace(
    noteId: string,
    user: AuthUser,
    input: { version: number; markdown: string; title?: string | null; thread?: string | null },
  ): Promise<WriteResult> {
    return this.write(noteId, user, input.version, input.thread, () => {
      const first = parseNote(input.markdown);
      return assignIds(ensureTitle(input.markdown, input.title, first.title !== null)).markdown;
    });
  }

  /**
   * Shared write path: lock the row, check the optimistic version, produce the
   * new markdown, re-parse, re-index, bump the version, record the diff. When the
   * title changes, the note's own self-links are rewritten in this write and every other
   * note linking to the old title is rewritten in the same transaction (provenance
   * "system: rename").
   */
  private async write(
    noteId: string,
    user: AuthUser,
    expectedVersion: number,
    threadId: string | null | undefined,
    produce: (currentMarkdown: string) => string,
  ): Promise<WriteResult> {
    const existing = await this.requireNote(noteId, user, true);

    const { result, rewritten } = await this.sequelize.transaction(async (transaction) => {
      const thread = await this.threadsService.resolve(user, existing.spaceId, threadId, transaction);
      const note = await this.notes.findByPk(noteId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!note) throw new NotFoundException(`Note ${noteId} not found`);
      if (note.version !== expectedVersion) {
        throw new ConflictException(this.stalePayload(note));
      }
      const before = note.markdown;
      const oldTitle = note.title;
      let markdown = produce(before);
      let parsed = parseNote(markdown);
      let title = (parsed.title ?? note.title).trim() || "Untitled";
      const titleChanged = title.trim().toLowerCase() !== oldTitle.trim().toLowerCase();
      // Who links to this note by its current title (before any row changes). The note itself is
      // not rewritten separately — that would bump its version twice — its self-links are part of
      // this write, so the stored markdown, blocks and version are produced once.
      const linkSources = titleChanged
        ? await this.linkSourcesTo(note.id, transaction)
        : new Map<string, Set<string>>();
      const selfRaws = linkSources.get(note.id);
      linkSources.delete(note.id);
      if (selfRaws?.size) {
        const own = rewriteWikilinks(markdown, renameTransform(selfRaws, title));
        if (own !== markdown) {
          markdown = own;
          parsed = parseNote(markdown);
          title = (parsed.title ?? note.title).trim() || "Untitled";
        }
      }
      await note.update(
        {
          markdown,
          title,
          blocks: parsed.blocks,
          outline: parsed.outline,
          version: note.version + 1,
          updatedBy: user.id,
          updatedByClient: user.clientId,
        },
        { transaction },
      );
      const links = await this.index(
        note,
        parsed,
        transaction,
        user,
        titleChanged ? await this.spaceRow(note.spaceId) : undefined,
      );
      await this.recordVersion(note, before, markdown, expectedVersion, thread, user, transaction);
      await this.threadsService.touch(thread.thread, noteId, "patched", transaction);
      const rewritten = titleChanged
        ? await this.rewriteLinkNotes(
            linkSources,
            (raws) => renameTransform(raws, title),
            "system: rename",
            user,
            transaction,
          )
        : [];
      return { result: { note, parsed, thread, links }, rewritten };
    });

    this.embeddingQueue.enqueue(noteId);
    for (const id of rewritten) this.embeddingQueue.enqueue(id);
    return result;
  }

  stalePayload(note: Note): StaleVersionPayload {
    return {
      error: "stale_version",
      message: `Note ${note.id} is at version ${note.version}; re-read it and retry with the current version`,
      version: note.version,
      markdown: note.markdown,
    };
  }

  /**
   * Move a note under another page, to the top level, and/or into another space.
   * Across spaces the whole subtree moves (ids, versions, threads and search chunks
   * untouched; links that cross the boundary are rewritten with a space prefix,
   * "system: move"). The decision itself is in `planMove` (pure, tested); this
   * gathers the facts and applies the plan.
   */
  async move(
    noteId: string,
    user: AuthUser,
    input: { parentId: string | null; position?: number | null; targetSpaceId?: string | null },
  ): Promise<MoveResult> {
    const note = await this.requireNote(noteId, user, true);
    const targetSpaceId = input.targetSpaceId ?? note.spaceId;
    const crossSpace = targetSpaceId !== note.spaceId;
    if (crossSpace) await this.spacesService.assertAccess(targetSpaceId, user.id);
    const parent = input.parentId ? await this.requireParent(targetSpaceId, input.parentId) : null;

    const [sourceRole, targetRole, descendantIds, parentAncestors, targetSiblings] = await Promise.all([
      this.spacesService.roleIn(note.spaceId, user.id),
      crossSpace ? this.spacesService.roleIn(targetSpaceId, user.id) : Promise.resolve(null),
      crossSpace || parent ? this.descendantIds(note.id) : Promise.resolve([]),
      parent ? this.ancestorIds(parent.id) : Promise.resolve([]),
      this.notes.findAll({
        where: { spaceId: targetSpaceId, parentId: parent ? parent.id : null, id: { [Op.ne]: note.id } },
        attributes: ["id", "title"],
      }),
    ]);
    const subtree = [note.id, ...descendantIds];
    const [incoming, members] = crossSpace
      ? await Promise.all([
          this.incomingLinkCount(subtree, note.spaceId),
          this.memberIds([note.spaceId, targetSpaceId]),
        ])
      : [0, new Map<string, string[]>()];

    let plan: MovePlan;
    try {
      plan = planMove({
        note: { id: note.id, title: note.title, spaceId: note.spaceId, parentId: note.parentId },
        targetSpaceId,
        targetParent: parent ? { id: parent.id, ancestorIds: parentAncestors } : null,
        descendantIds,
        targetSiblings: targetSiblings.map((s) => ({ id: s.id, title: s.title })),
        roles: { source: sourceRole, target: targetRole },
        incomingLinksFromSource: incoming,
        members: { source: members.get(note.spaceId) ?? [], target: members.get(targetSpaceId) ?? [] },
      });
    } catch (err) {
      if (err instanceof MoveError) {
        if (err.code === "forbidden") throw new ForbiddenException(err.message);
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    const rewritten = await this.sequelize.transaction(async (transaction) => {
      const touched: string[] = [];
      if (plan.crossSpace) {
        const [sourceSpace, targetSpace] = await Promise.all([
          this.spaceRow(note.spaceId),
          this.spaceRow(targetSpaceId),
        ]);
        // Link rows to rewrite, gathered before anything moves:
        // outgoing = moved notes linking to notes that stay in the old space;
        // incoming = old-space notes linking to the moved notes.
        const outgoing = (await this.sequelize.query(
          `SELECT l.from_note_id AS "fromNoteId", l.raw_target AS "rawTarget" FROM note_links l
           JOIN notes t ON t.id = l.to_note_id
           WHERE l.from_note_id IN (:moved) AND t.space_id = :oldSpace AND t.id NOT IN (:moved)`,
          { type: QueryTypes.SELECT, replacements: { moved: plan.moved, oldSpace: note.spaceId }, transaction },
        )) as { fromNoteId: string; rawTarget: string }[];
        const incoming = (await this.sequelize.query(
          `SELECT l.from_note_id AS "fromNoteId", l.raw_target AS "rawTarget" FROM note_links l
           JOIN notes f ON f.id = l.from_note_id
           WHERE l.to_note_id IN (:moved) AND f.space_id = :oldSpace AND f.id NOT IN (:moved)`,
          { type: QueryTypes.SELECT, replacements: { moved: plan.moved, oldSpace: note.spaceId }, transaction },
        )) as { fromNoteId: string; rawTarget: string }[];

        await this.notes.update(
          { spaceId: targetSpaceId },
          { where: { id: { [Op.in]: plan.moved } }, transaction, silent: true },
        );

        // Wikilinks keep working across the move: prefix the links that now cross a space
        // boundary, each rewrite a normal versioned write ("system: move") in this transaction.
        if (sourceSpace) {
          touched.push(
            ...(await this.rewriteLinkNotes(
              groupRawTargets(outgoing),
              (raws) => (inner) => {
                const l = parseWikilink(inner);
                return raws.has(l.raw) ? prefixLinkSpace(l, sourceSpace.name) : null;
              },
              "system: move",
              user,
              transaction,
            )),
          );
        }
        if (targetSpace) {
          touched.push(
            ...(await this.rewriteLinkNotes(
              groupRawTargets(incoming),
              (raws) => (inner) => {
                const l = parseWikilink(inner);
                return raws.has(l.raw) ? prefixLinkSpace(l, targetSpace.name) : null;
              },
              "system: move",
              user,
              transaction,
            )),
          );
        }
        // Unprefixed links of the moved notes (and dangling ones) resolve against the new space.
        for (const n of await this.notes.findAll({
          where: { id: { [Op.in]: plan.moved } },
          transaction,
          order: [["id", "ASC"]],
        })) {
          await this.syncLinks(n, parseNote(n.markdown), transaction, user, targetSpace ?? undefined);
        }
      }
      const siblings = await this.notes.findAll({
        where: { spaceId: targetSpaceId, parentId: parent ? parent.id : null, id: { [Op.ne]: note.id } },
        attributes: ["id", "position"],
        order: [
          ["position", "ASC"],
          ["createdAt", "ASC"],
        ],
        transaction,
      });
      const ids = siblings.map((s) => s.id);
      const at =
        input.position === null || input.position === undefined
          ? ids.length
          : Math.min(Math.max(input.position, 0), ids.length);
      ids.splice(at, 0, note.id);
      for (let i = 0; i < ids.length; i++) {
        await this.notes.update(
          ids[i] === note.id ? { parentId: parent ? parent.id : null, position: i } : { position: i },
          { where: { id: ids[i] }, transaction, silent: true },
        );
      }
      // The move is an activity event too: record it on the caller's current thread
      // (same implicit rules as any other write) so the home page can show it.
      const movedThread = await this.threadsService.resolve(user, targetSpaceId, null, transaction);
      await this.threadsService.touch(movedThread.thread, note.id, "moved", transaction);
      return touched;
    });

    // Rewritten notes changed their Markdown; their embeddings must follow.
    for (const id of rewritten) this.embeddingQueue.enqueue(id);

    return {
      note: await this.get(noteId, user),
      moved: plan.moved,
      fromSpace: note.spaceId,
      toSpace: targetSpaceId,
      collisions: plan.collisions,
      warnings: plan.warnings,
    };
  }

  /** Every descendant of a note, any depth, in one recursive query. */
  private async descendantIds(noteId: string): Promise<string[]> {
    const rows = (await this.sequelize.query(
      `WITH RECURSIVE sub AS (
         SELECT id FROM notes WHERE parent_id = :id
         UNION
         SELECT n.id FROM notes n JOIN sub ON n.parent_id = sub.id
       )
       SELECT id FROM sub`,
      { type: QueryTypes.SELECT, replacements: { id: noteId } },
    )) as { id: string }[];
    return rows.map((r) => r.id);
  }

  /** Notes in `spaceId` outside `ids` that link to any of `ids`. */
  private async incomingLinkCount(ids: string[], spaceId: string): Promise<number> {
    const [row] = (await this.sequelize.query(
      `SELECT count(DISTINCT l.from_note_id)::int AS cnt FROM note_links l
       JOIN notes f ON f.id = l.from_note_id
       WHERE l.to_note_id IN (:ids) AND f.space_id = :spaceId AND f.id NOT IN (:ids)`,
      { type: QueryTypes.SELECT, replacements: { ids, spaceId } },
    )) as { cnt: number }[];
    return row?.cnt ?? 0;
  }

  /** User ids per space (owners always have a membership row). */
  private async memberIds(spaceIds: string[]): Promise<Map<string, string[]>> {
    const rows = (await this.sequelize.query(`SELECT space_id, user_id FROM space_members WHERE space_id IN (:ids)`, {
      type: QueryTypes.SELECT,
      replacements: { ids: spaceIds },
    })) as { space_id: string; user_id: string }[];
    const out = new Map<string, string[]>();
    for (const r of rows) out.set(r.space_id, [...(out.get(r.space_id) ?? []), r.user_id]);
    return out;
  }

  /** Children are re-parented to the deleted note's parent; everything else cascades. */
  async delete(noteId: string, user: AuthUser): Promise<void> {
    const note = await this.requireNote(noteId, user, true);
    await this.sequelize.transaction(async (transaction) => {
      await this.notes.update({ parentId: note.parentId }, { where: { parentId: note.id }, transaction, silent: true });
      await note.destroy({ transaction });
    });
  }

  // -------------------------------------------------------------- link backfill

  /**
   * The migration that grew `note_links` recreated the table, so on an existing deployment every
   * note lost its link rows until it is written again: empty backlinks panels and plain-text
   * inline links. This rebuilds them in the background at boot (nothing in the request path waits
   * for it) and is a cheap no-op afterwards — no candidates, no work.
   */
  onApplicationBootstrap(): void {
    // Fire-and-forget: neither boot nor request handling waits, and a failure must never be an
    // unhandled rejection that takes the process down.
    void this.backfillMissingLinks().catch((err: unknown) =>
      this.logger.error(`Link backfill stopped: ${err instanceof Error ? err.message : String(err)}`),
    );
  }

  async backfillMissingLinks(): Promise<void> {
    let ids: string[];
    try {
      ids = await this.linkBackfillCandidates();
    } catch (err) {
      this.logger.error(`Link backfill scan failed: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!ids.length) {
      this.logger.debug("Link backfill: no notes without link rows");
      return;
    }
    this.logger.log(`Link backfill: rebuilding links for ${ids.length} note(s) in batches of ${LINK_BACKFILL_BATCH}`);
    let synced = 0;
    let skipped = 0;
    let failed = 0;
    for (let i = 0; i < ids.length; i += LINK_BACKFILL_BATCH) {
      for (const id of ids.slice(i, i + LINK_BACKFILL_BATCH)) {
        // One bad note must not stop the pass.
        try {
          if (await this.syncStoredLinks(id)) synced++;
          else skipped++;
        } catch (err) {
          failed++;
          this.logger.warn(`Link backfill failed for note ${id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    this.logger.log(`Link backfill done: ${synced} rebuilt, ${skipped} skipped, ${failed} failed`);
  }

  /** Notes whose Markdown mentions a link but that have no rows: one sequential scan, most recently changed first. */
  private async linkBackfillCandidates(): Promise<string[]> {
    const rows = (await this.sequelize.query(
      `SELECT n.id FROM notes n
       WHERE n.markdown LIKE '%[[%'
         AND NOT EXISTS (SELECT 1 FROM note_links l WHERE l.from_note_id = n.id)
       ORDER BY n.updated_at DESC, n.id DESC`,
      { type: QueryTypes.SELECT },
    )) as { id: string }[];
    return rows.map((r) => r.id);
  }

  /**
   * Re-sync one note's link rows in a short transaction, resolving as the user who last wrote it
   * (own space only when the note has no updater). Skipped, not blocked, when a write holds the
   * row: that write syncs the links itself. Text, version and chunks are untouched.
   */
  private async syncStoredLinks(noteId: string): Promise<boolean> {
    return this.sequelize.transaction(async (transaction) => {
      const note = await this.notes.findByPk(noteId, { transaction, lock: transaction.LOCK.UPDATE, skipLocked: true });
      if (!note) return false;
      const actor = note.updatedBy ? { id: note.updatedBy } : null;
      await this.syncLinks(note, parseNote(note.markdown ?? ""), transaction, actor);
      return true;
    });
  }

  // ----------------------------------------------------------------- reads

  async requireNote(noteId: string, user: AuthUser, write = false): Promise<Note> {
    const note = UUID_RE.test(noteId) ? await this.notes.findByPk(noteId) : null;
    if (!note) throw new NotFoundException(`Note ${noteId} not found`);
    await this.spacesService.assertAccess(note.spaceId, user.id, write);
    return note;
  }

  async get(noteId: string, user: AuthUser): Promise<NoteDto> {
    const note = await this.requireNote(noteId, user);
    return this.toDto(note, user);
  }

  /**
   * Note + links. Outgoing links carry the raw text as written; targets in spaces the
   * reader cannot see are stripped to `visible: false` (the raw link may leak nothing).
   * Lists are capped at 20 with the full counts alongside.
   */
  async toDto(note: Note, user: AuthUser): Promise<NoteDto> {
    const accessible = new Set(await this.spacesService.accessibleSpaceIds(user.id));
    const [linkRows, backlinkRows, backlinksTotal, breadcrumbs, children] = await Promise.all([
      this.sequelize.query(
        `SELECT l.raw_target AS "rawTarget", l.label, l.to_note_id AS "noteId", l.to_block AS "blockId",
                l.reason, n.title, n.space_id AS "spaceId"
         FROM note_links l LEFT JOIN notes n ON n.id = l.to_note_id
         WHERE l.from_note_id = :id ORDER BY lower(l.raw_target)`,
        { type: QueryTypes.SELECT, replacements: { id: note.id } },
      ) as Promise<
        {
          rawTarget: string;
          label: string | null;
          noteId: string | null;
          blockId: string | null;
          reason: LinkReason | null;
          title: string | null;
          spaceId: string | null;
        }[]
      >,
      this.sequelize.query(
        `SELECT * FROM (
           SELECT DISTINCT ON (l.from_note_id) f.id AS "noteId", f.title, l.from_block AS "blockId", l.raw_target AS "rawTarget"
           FROM note_links l JOIN notes f ON f.id = l.from_note_id
           WHERE l.to_note_id = :id AND f.id <> :id AND (f.space_id = :spaceId OR f.space_id IN (:accessible))
           ORDER BY l.from_note_id, lower(l.raw_target)
         ) t ORDER BY lower(t.title) LIMIT ${LINK_CAP}`,
        { type: QueryTypes.SELECT, replacements: { id: note.id, spaceId: note.spaceId, accessible: [...accessible] } },
      ) as Promise<{ noteId: string; title: string; blockId: string; rawTarget: string }[]>,
      this.sequelize.query(
        `SELECT count(DISTINCT l.from_note_id)::int AS cnt FROM note_links l JOIN notes f ON f.id = l.from_note_id
         WHERE l.to_note_id = :id AND f.id <> :id AND (f.space_id = :spaceId OR f.space_id IN (:accessible))`,
        { type: QueryTypes.SELECT, replacements: { id: note.id, spaceId: note.spaceId, accessible: [...accessible] } },
      ) as Promise<{ cnt: number }[]>,
      this.breadcrumbs(note),
      this.children(note.id),
    ]);

    const links: NoteLinkDto[] = linkRows.map((l) => {
      const visible = linkVisible(l.spaceId, note.spaceId, accessible);
      return {
        rawTarget: l.rawTarget,
        label: l.label,
        title: visible ? l.title : null,
        noteId: visible ? l.noteId : null,
        blockId: visible ? l.blockId : null,
        reason: l.noteId ? null : l.reason,
        visible,
      };
    });

    // One entry per linking note (first link wins); context from the block or line holding it.
    const perNote = new Map<string, { noteId: string; title: string; blockId: string; rawTarget: string }>();
    for (const row of backlinkRows) if (!perNote.has(row.noteId)) perNote.set(row.noteId, row);
    const picked = [...perNote.values()].slice(0, LINK_CAP);
    const sources = picked.length
      ? await this.notes.findAll({
          where: { id: { [Op.in]: picked.map((p) => p.noteId) } },
          attributes: ["id", "markdown", "blocks"],
        })
      : [];
    const byId = new Map(sources.map((s) => [s.id, s]));
    const backlinks: NoteBacklinkDto[] = picked.map((p) => {
      const src = byId.get(p.noteId);
      return { ...p, context: linkContext(src?.markdown ?? "", src?.blocks ?? [], p.blockId ?? "", p.rawTarget) };
    });

    return {
      id: note.id,
      spaceId: note.spaceId,
      parentId: note.parentId ?? null,
      position: note.position,
      title: note.title,
      markdown: note.markdown,
      blocks: note.blocks,
      outline: note.outline,
      version: note.version,
      backlinks,
      backlinksTotal: backlinksTotal[0]?.cnt ?? 0,
      links: links.slice(0, LINK_CAP),
      linksTotal: linkRows.length,
      breadcrumbs,
      children,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
      updatedByClient: note.updatedByClient,
    };
  }

  toSummary(
    note: Pick<
      Note,
      "id" | "spaceId" | "title" | "parentId" | "position" | "version" | "updatedAt" | "updatedByClient" | "markdown"
    >,
  ): NoteSummaryDto {
    return {
      id: note.id,
      spaceId: note.spaceId,
      title: note.title,
      parentId: note.parentId ?? null,
      position: note.position,
      version: note.version,
      updatedAt: new Date(note.updatedAt).toISOString(),
      updatedByClient: note.updatedByClient,
      snippet: snippetFromMarkdown(note.markdown ?? ""),
    };
  }

  /** Root → parent chain (excluding the note itself). */
  async breadcrumbs(note: Note): Promise<NoteRef[]> {
    const crumbs: NoteRef[] = [];
    let parentId = note.parentId;
    const seen = new Set<string>([note.id]);
    while (parentId && !seen.has(parentId) && crumbs.length < 64) {
      seen.add(parentId);
      const parent = await this.notes.findByPk(parentId, { attributes: ["id", "title", "parentId"] });
      if (!parent) break;
      crumbs.unshift({ id: parent.id, title: parent.title });
      parentId = parent.parentId;
    }
    return crumbs;
  }

  async children(noteId: string): Promise<{ id: string; title: string; updatedAt: string }[]> {
    const rows = await this.notes.findAll({
      where: { parentId: noteId },
      attributes: ["id", "title", "updatedAt"],
      order: [
        ["position", "ASC"],
        ["createdAt", "ASC"],
      ],
    });
    return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updatedAt.toISOString() }));
  }

  async list(
    spaceId: string,
    user: AuthUser,
    opts: { q?: string | null; limit?: number; cursor?: string | null } = {},
  ): Promise<NoteSummaryDto[]> {
    await this.spacesService.assertAccess(spaceId, user.id);
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const where: Record<string | symbol, unknown> = { spaceId };
    if (opts.q?.trim()) where.title = { [Op.iLike]: `%${opts.q.trim().replace(/[%_]/g, "\\$&")}%` };
    const cursor = decodeCursor(opts.cursor);
    if (cursor) {
      where[Op.or as unknown as string] = [
        { updatedAt: { [Op.lt]: cursor.at } },
        { updatedAt: cursor.at, id: { [Op.lt]: cursor.id } },
      ];
    }
    const rows = await this.notes.findAll({
      where,
      attributes: {
        exclude: ["blocks", "outline", "markdown"],
        include: [[Sequelize.literal("left(markdown, 1200)"), "markdown"]],
      },
      order: [
        ["updatedAt", "DESC"],
        ["id", "DESC"],
      ],
      limit,
    });
    return rows.map((r) => this.toSummary(r));
  }

  /** Recently changed notes across all accessible spaces (or one). */
  async recent(user: AuthUser, spaceId?: string | null, limit = 20): Promise<NoteSummaryDto[]> {
    const spaceIds = spaceId ? [spaceId] : await this.spacesService.accessibleSpaceIds(user.id);
    if (spaceId) await this.spacesService.assertAccess(spaceId, user.id);
    const rows = await this.notes.findAll({
      where: { spaceId: { [Op.in]: spaceIds } },
      attributes: {
        exclude: ["blocks", "outline", "markdown"],
        include: [[Sequelize.literal("left(markdown, 1200)"), "markdown"]],
      },
      order: [["updatedAt", "DESC"]],
      limit: Math.min(Math.max(limit, 1), 100),
    });
    return rows.map((r) => this.toSummary(r));
  }

  async tree(spaceId: string, user: AuthUser): Promise<NoteTreeNode[]> {
    await this.spacesService.assertAccess(spaceId, user.id);
    const rows = await this.notes.findAll({
      where: { spaceId },
      attributes: ["id", "title", "parentId", "position", "updatedAt"],
      order: [
        ["position", "ASC"],
        ["createdAt", "ASC"],
      ],
    });
    return buildTree(
      rows.map((r) => ({
        id: r.id,
        title: r.title,
        parentId: r.parentId ?? null,
        position: r.position,
        updatedAt: r.updatedAt.toISOString(),
      })),
    );
  }

  async versions(noteId: string, user: AuthUser): Promise<NoteVersionDto[]> {
    await this.requireNote(noteId, user);
    const rows = await this.versionRows.findAll({ where: { noteId }, order: [["version", "DESC"]] });
    return rows.map((v) => ({
      id: v.id,
      noteId: v.noteId,
      version: v.version,
      baseVersion: v.baseVersion,
      diff: v.diff,
      clientId: v.clientId,
      threadId: v.threadId ?? null,
      userId: v.userId ?? null,
      createdAt: v.createdAt.toISOString(),
    }));
  }

  /**
   * Target space + parent for create_note / move_note. A parent note id decides the space
   * (a mismatching `space` is an error); a title path resolves in `space`, else the fallback
   * (the default space, or `fallbackSpaceId` such as the moved note's own space).
   */
  async resolvePlacement(
    user: AuthUser,
    input: { space?: string | null; parent?: string | null },
    fallbackSpaceId?: string,
  ): Promise<Placement> {
    return resolvePlacement(
      {
        noteById: (id) => this.notes.findByPk(id, { attributes: ["id", "spaceId"] }),
        roleIn: (spaceId) => this.spacesService.roleIn(spaceId, user.id),
        spaceById: (spaceId) => this.spacesService.findById(spaceId),
        resolveSpace: async (ref) =>
          !ref && fallbackSpaceId
            ? this.spacesService.assertAccess(fallbackSpaceId, user.id)
            : this.spacesService.resolve(user.id, ref),
        resolveTitlePath: (spaceId, path) => this.resolveParentRef(spaceId, path),
      },
      input,
    );
  }

  /**
   * Resolve a parent reference inside a space: a note id, or a title path such as
   * "Projects/Minne" walked from the top level, case-insensitively.
   */
  async resolveParentRef(spaceId: string, ref: string): Promise<Note> {
    const needle = ref.trim();
    if (UUID_RE.test(needle)) {
      const note = await this.notes.findOne({ where: { id: needle, spaceId } });
      if (!note) throw new NotFoundException(`Parent note ${needle} not found in this space`);
      return note;
    }
    const segments = needle
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length === 0) throw new BadRequestException("Parent path is empty");
    let parentId: string | null = null;
    let current: Note | null = null;
    for (const segment of segments) {
      current = await this.notes.findOne({
        where: {
          spaceId,
          parentId,
          [Op.and]: [Sequelize.where(Sequelize.fn("lower", Sequelize.col("title")), segment.toLowerCase())],
        },
        order: [["position", "ASC"]],
      });
      if (!current) {
        throw new NotFoundException(`No note titled "${segment}" at "${segments.join("/")}" in this space`);
      }
      parentId = current.id;
    }
    return current as Note;
  }

  // ------------------------------------------------------------- internals

  private async requireParent(spaceId: string, parentId: string): Promise<Note> {
    const parent = await this.notes.findByPk(parentId, { attributes: ["id", "spaceId", "parentId"] });
    if (!parent) throw new BadRequestException(`Parent note ${parentId} not found`);
    if (parent.spaceId !== spaceId) throw new BadRequestException("Parent note is in a different space");
    return parent;
  }

  private async ancestorIds(noteId: string): Promise<string[]> {
    const out: string[] = [];
    let current: string | null = noteId;
    while (current && out.length < 256) {
      out.push(current);
      const row: Note | null = await this.notes.findByPk(current, { attributes: ["id", "parentId"] });
      current = row?.parentId ?? null;
      if (current && out.includes(current)) break;
    }
    return out;
  }

  private async nextPosition(spaceId: string, parentId: string | null, transaction: Transaction): Promise<number> {
    const [row] = (await this.sequelize.query(
      `SELECT COALESCE(MAX(position), -1) + 1 AS next FROM notes
       WHERE space_id = :spaceId AND parent_id IS NOT DISTINCT FROM :parentId`,
      { type: QueryTypes.SELECT, replacements: { spaceId, parentId }, transaction },
    )) as { next: number }[];
    return Number(row?.next ?? 0);
  }

  /** Wikilinks + search chunks for a freshly parsed note; runs inside the write transaction. */
  private async index(
    note: Note,
    parsed: ParsedNote,
    transaction: Transaction,
    user: AuthUser,
    repointSpace?: { id: string; name: string; slug: string } | null,
  ): Promise<LinkReport> {
    const links = await this.syncLinks(note, parsed, transaction, user, repointSpace);

    // Chunks: keep rows whose text is unchanged (their embeddings survive), replace the rest.
    const next = chunkNote(parsed);
    const existing = await this.chunks.findAll({ where: { noteId: note.id }, transaction });
    const pool = new Map<string, Chunk[]>();
    for (const c of existing) {
      const arr = pool.get(c.text) ?? [];
      arr.push(c);
      pool.set(c.text, arr);
    }
    const keep = new Set<string>();
    for (const c of next) {
      const reusable = pool.get(c.text)?.shift();
      if (reusable) {
        keep.add(reusable.id);
        if (reusable.blockId !== c.blockId || reusable.ord !== c.ord) {
          await reusable.update({ blockId: c.blockId, ord: c.ord }, { transaction });
        }
      } else {
        await this.chunks.create({ noteId: note.id, blockId: c.blockId, ord: c.ord, text: c.text }, { transaction });
      }
    }
    const stale = existing.filter((c) => !keep.has(c.id)).map((c) => c.id);
    if (stale.length) await this.chunks.destroy({ where: { id: { [Op.in]: stale } }, transaction });
    return links;
  }

  /**
   * Rebuild the note's outgoing link rows: resolve every wikilink, store the outcome
   * (target, anchor, reason) and report it back to the writer. When `repointSpace` is
   * given (the note was created or renamed), unresolved links elsewhere that now match
   * this title are re-resolved too. Only the writer's id matters here (which spaces may be
   * linked to); `null` — the link backfill of an ancient note — resolves inside its own space only.
   */
  private async syncLinks(
    note: Note,
    parsed: ParsedNote,
    transaction: Transaction,
    user: Pick<AuthUser, "id"> | null,
    repointSpace?: { id: string; name: string; slug: string } | null,
  ): Promise<LinkReport> {
    await this.links.destroy({ where: { fromNoteId: note.id }, transaction });
    const accessible = user ? await this.spacesService.accessibleSpaceIds(user.id) : [note.spaceId];
    const queries = this.linkQueries(transaction, accessible);
    const report: LinkReport = { resolved: 0, unresolved: [] };
    const seen = new Set<string>();
    for (const link of parsed.links) {
      const fromBlock = link.blockId ?? "";
      const rawTarget = link.raw.slice(0, 255);
      const key = `${fromBlock}\u0000${rawTarget}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const r = await resolveWikilinkTarget(link, note.spaceId, queries);
      let toBlock: string | null = null;
      if (r.noteId && link.anchor) {
        const targetBlocks =
          r.noteId === note.id
            ? parsed.blocks
            : ((await this.notes.findByPk(r.noteId, { attributes: ["blocks"], transaction }))?.blocks ?? []);
        toBlock = resolveAnchorInBlocks(targetBlocks, link.anchor);
      }
      await this.links.create(
        {
          fromNoteId: note.id,
          fromBlock,
          rawTarget,
          label: link.label ? link.label.slice(0, 255) : null,
          toNoteId: r.noteId,
          toBlock,
          reason: r.reason,
        },
        { transaction },
      );
      if (r.noteId) report.resolved += 1;
      else
        report.unresolved.push({
          raw: link.raw,
          reason: r.reason ?? "not_found",
          ...(r.candidates.length ? { candidates: r.candidates } : {}),
        });
    }
    if (repointSpace) await this.repointUnresolved(note, repointSpace, queries, transaction);
    return report;
  }

  /**
   * Create/rename: links elsewhere that could not resolve before may resolve now. Candidates
   * are dangling rows in this space, or rows in any space carrying this space's `name:` prefix,
   * pre-filtered by the title text; the resolver has the final say.
   */
  private async repointUnresolved(
    note: Note,
    space: { id: string; name: string; slug: string },
    queries: LinkQueries,
    transaction: Transaction,
  ): Promise<void> {
    const needle = `%${note.title.trim().toLowerCase().replace(/[%_]/g, "\\$&")}%`;
    const rows = (await this.sequelize.query(
      `SELECT l.from_note_id AS "fromNoteId", l.from_block AS "fromBlock", l.raw_target AS "rawTarget", f.space_id AS "fromSpaceId"
       FROM note_links l JOIN notes f ON f.id = l.from_note_id
       WHERE l.to_note_id IS NULL AND f.id <> :noteId
         AND (f.space_id = :spaceId
              OR (position(':' in l.raw_target) > 0
                  AND (lower(split_part(l.raw_target, ':', 1)) = lower(:spaceName) OR split_part(l.raw_target, ':', 1) = :spaceSlug)))
         AND lower(l.raw_target) LIKE :needle
       LIMIT 200`,
      {
        type: QueryTypes.SELECT,
        replacements: { noteId: note.id, spaceId: space.id, spaceName: space.name, spaceSlug: space.slug, needle },
        transaction,
      },
    )) as { fromNoteId: string; fromBlock: string; rawTarget: string; fromSpaceId: string }[];

    for (const row of rows) {
      const r = await resolveWikilinkTarget(parseWikilink(row.rawTarget), row.fromSpaceId, queries);
      if (!r.noteId) continue;
      await this.links.update(
        { toNoteId: r.noteId, reason: null },
        { where: { fromNoteId: row.fromNoteId, fromBlock: row.fromBlock, rawTarget: row.rawTarget }, transaction },
      );
    }
  }

  /** `LinkQueries` over Sequelize, scoped to the spaces the writer can see. */
  private linkQueries(transaction: Transaction, accessible: string[]): LinkQueries {
    const order: [string, string][] = [
      ["position", "ASC"],
      ["createdAt", "ASC"],
    ];
    const byTitle = (spaceId: string, title: string, parentId?: string | null) =>
      this.notes.findAll({
        where: {
          spaceId,
          ...(parentId === undefined ? {} : { parentId: parentId as string | null }),
          [Op.and]: [Sequelize.where(Sequelize.fn("lower", Sequelize.col("title")), title.trim().toLowerCase())],
        },
        attributes: ["id", "title"],
        order,
        limit: 6,
        transaction,
      });
    return {
      byTitle: async (spaceId, title) => (await byTitle(spaceId, title)).map((n) => ({ id: n.id, title: n.title })),
      byTitleUnder: async (spaceId, parentId, title) =>
        (await byTitle(spaceId, title, parentId)).map((n) => ({ id: n.id, title: n.title })),
      spaceByName: async (ref) => {
        if (!accessible.length) return [];
        const rows = (await this.sequelize.query(
          `SELECT id FROM spaces WHERE id IN (:ids) AND (slug = :slug OR lower(name) = lower(:name)) LIMIT 2`,
          {
            type: QueryTypes.SELECT,
            replacements: { ids: accessible, slug: ref.trim().toLowerCase(), name: ref.trim() },
            transaction,
          },
        )) as { id: string }[];
        return rows;
      },
    };
  }

  /** Sources (note id → raw targets) whose links currently resolve to `noteId`. */
  private async linkSourcesTo(noteId: string, transaction: Transaction): Promise<Map<string, Set<string>>> {
    const rows = (await this.sequelize.query(
      `SELECT from_note_id AS "fromNoteId", raw_target AS "rawTarget" FROM note_links WHERE to_note_id = :id`,
      { type: QueryTypes.SELECT, replacements: { id: noteId }, transaction },
    )) as { fromNoteId: string; rawTarget: string }[];
    return groupRawTargets(rows);
  }

  /**
   * Rewrite the given raw targets in the source notes' Markdown (rename / cross-space move):
   * each changed note gets a versioned write with `provenance` as its client id, inside the
   * caller's transaction, and its links are re-synced. Returns the ids whose text changed.
   */
  private async rewriteLinkNotes(
    sources: Map<string, Set<string>>,
    transformFor: (raws: Set<string>) => (inner: string) => string | null,
    provenance: string,
    user: AuthUser,
    transaction: Transaction,
  ): Promise<string[]> {
    const touched: string[] = [];
    for (const noteId of [...sources.keys()].sort()) {
      const raws = sources.get(noteId)!;
      const transform = transformFor(raws);
      const source = await this.notes.findByPk(noteId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!source) continue;
      const before = source.markdown;
      const markdown = rewriteWikilinks(before, transform);
      if (markdown === before) continue;
      const parsed = parseNote(markdown);
      const title = (parsed.title ?? source.title).trim() || "Untitled";
      const baseVersion = source.version;
      await source.update(
        {
          markdown,
          title,
          blocks: parsed.blocks,
          outline: parsed.outline,
          version: baseVersion + 1,
          updatedBy: user.id,
          updatedByClient: provenance,
        },
        { transaction },
      );
      await this.syncLinks(source, parsed, transaction, user);
      await this.recordSystemVersion(source, before, markdown, baseVersion, provenance, transaction);
      touched.push(noteId);
    }
    return touched;
  }

  /** Version row for a system rewrite (rename / move housekeeping): no thread, no user credit. */
  private async recordSystemVersion(
    note: Note,
    before: string,
    after: string,
    beforeVersion: number,
    clientId: string,
    transaction: Transaction,
  ): Promise<void> {
    await this.versionRows.create(
      {
        noteId: note.id,
        version: note.version,
        baseVersion: beforeVersion,
        diff: createPatch(`${note.id}.md`, before, after),
        clientId,
        threadId: null,
        userId: null,
      },
      { transaction },
    );
  }

  private async spaceRow(spaceId: string): Promise<{ id: string; name: string; slug: string } | null> {
    const [row] = (await this.sequelize.query(`SELECT id, name, slug FROM spaces WHERE id = :id`, {
      type: QueryTypes.SELECT,
      replacements: { id: spaceId },
    })) as { id: string; name: string; slug: string }[];
    return row ?? null;
  }

  /**
   * Unified diff per version. Consecutive versions from the same thread within
   * 10 minutes are merged: the previous row's diff is replaced by one from its
   * base (reconstructed by reverse-applying the stored diff) to the new text.
   */
  private async recordVersion(
    note: Note,
    before: string,
    after: string,
    beforeVersion: number,
    thread: ThreadResolution,
    user: AuthUser,
    transaction: Transaction,
  ): Promise<void> {
    const name = `${note.id}.md`;
    const latest = await this.versionRows.findOne({
      where: { noteId: note.id },
      order: [["version", "DESC"]],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (latest && shouldMergeVersions(latest, { threadId: thread.thread.id, now: new Date() })) {
      const base = reconstructBase(before, latest.diff);
      if (base !== null) {
        await latest.update({ version: note.version, diff: createPatch(name, base, after) }, { transaction });
        return;
      }
      this.logger.warn(`Could not reverse diff for note ${note.id} v${latest.version}; writing a separate version`);
    }
    await this.versionRows.create(
      {
        noteId: note.id,
        version: note.version,
        baseVersion: beforeVersion,
        diff: createPatch(name, before, after),
        clientId: user.clientId,
        threadId: thread.thread.id,
        userId: user.id,
      },
      { transaction },
    );
  }
}

/** Text at a version row's base, from the text at its head and its stored diff. */
export function reconstructBase(head: string, diffText: string): string | null {
  try {
    const [patch] = parsePatch(diffText);
    if (!patch) return null;
    const base = applyUnifiedPatch(head, reversePatch(patch));
    return base === false ? null : base;
  } catch {
    return null;
  }
}

export function buildTree(
  rows: { id: string; title: string; parentId: string | null; position: number; updatedAt: string }[],
): NoteTreeNode[] {
  const nodes = new Map<string, NoteTreeNode>();
  for (const r of rows) nodes.set(r.id, { ...r, children: [] });
  const roots: NoteTreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (list: NoteTreeNode[]) => {
    list.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
    for (const n of list) sort(n.children);
  };
  sort(roots);
  return roots;
}
