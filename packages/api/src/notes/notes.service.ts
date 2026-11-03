import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Op, QueryTypes, Sequelize, Transaction } from "sequelize";
import { applyPatch as applyUnifiedPatch, createPatch, parsePatch, reversePatch } from "diff";
import type { AuthUser } from "../auth/auth-user";
import { SpacesService } from "../spaces/spaces.service";
import { ThreadResolution, ThreadsService, decodeCursor } from "../threads/threads.service";
import { EmbeddingQueue } from "../embeddings/embedding-queue";
import { applyPatch, assignIds, chunkNote, parseNote, PatchError } from "./core";
import type { Block, OutlineItem, ParsedNote, PatchOp } from "./core";
import { Chunk } from "./chunk.model";
import { Note } from "./note.model";
import { NoteLink } from "./note-link.model";
import { NoteVersion } from "./note-version.model";
import { ensureTitle, normalizeWikilink, shouldMergeVersions, snippetFromMarkdown } from "./note-helpers";
import { PatchOpsSchema, describeZodError } from "./patch-op.schema";

export interface NoteRef {
  id: string;
  title: string;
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
  backlinks: NoteRef[];
  /** Outgoing wikilinks; `id` is null while the target title does not exist yet. */
  links: { id: string | null; title: string }[];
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
}

export interface StaleVersionPayload {
  error: "stale_version";
  message: string;
  version: number;
  markdown: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class NotesService {
  private readonly logger = new Logger(NotesService.name);

  constructor(
    @InjectModel(Note) private readonly notes: typeof Note,
    @InjectModel(NoteLink) private readonly links: typeof NoteLink,
    @InjectModel(NoteVersion) private readonly versionRows: typeof NoteVersion,
    @InjectModel(Chunk) private readonly chunks: typeof Chunk,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly spacesService: SpacesService,
    private readonly threadsService: ThreadsService,
    private readonly embeddingQueue: EmbeddingQueue
  ) {}

  // ---------------------------------------------------------------- writes

  async create(
    spaceId: string,
    user: AuthUser,
    input: { title?: string | null; markdown: string; parentId?: string | null; thread?: string | null }
  ): Promise<WriteResult> {
    await this.spacesService.assertAccess(spaceId, user.id, true);
    const parentId = input.parentId ? (await this.requireParent(spaceId, input.parentId)).id : null;

    const first = parseNote(input.markdown ?? "");
    const withTitle = ensureTitle(input.markdown ?? "", input.title, first.title !== null);
    const { markdown } = assignIds(withTitle);
    const parsed = parseNote(markdown);
    const title = (parsed.title ?? input.title ?? "Untitled").trim() || "Untitled";

    const { note, thread } = await this.sequelize.transaction(async (transaction) => {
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
        { transaction }
      );
      await this.index(note, parsed, transaction);
      await this.recordVersion(note, "", markdown, 0, thread, user, transaction);
      await this.threadsService.touch(thread.thread, note.id, "created", transaction);
      return { note, thread };
    });
    this.embeddingQueue.enqueue(note.id);
    return { note, parsed, thread };
  }

  async patch(
    noteId: string,
    user: AuthUser,
    input: { version: number; ops: unknown; thread?: string | null }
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
    input: { version: number; markdown: string; title?: string | null; thread?: string | null }
  ): Promise<WriteResult> {
    return this.write(noteId, user, input.version, input.thread, () => {
      const first = parseNote(input.markdown);
      return assignIds(ensureTitle(input.markdown, input.title, first.title !== null)).markdown;
    });
  }

  /**
   * Shared write path: lock the row, check the optimistic version, produce the
   * new markdown, re-parse, re-index, bump the version, record the diff.
   */
  private async write(
    noteId: string,
    user: AuthUser,
    expectedVersion: number,
    threadId: string | null | undefined,
    produce: (currentMarkdown: string) => string
  ): Promise<WriteResult> {
    const existing = await this.requireNote(noteId, user, true);

    const result = await this.sequelize.transaction(async (transaction) => {
      const thread = await this.threadsService.resolve(user, existing.spaceId, threadId, transaction);
      const note = await this.notes.findByPk(noteId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!note) throw new NotFoundException(`Note ${noteId} not found`);
      if (note.version !== expectedVersion) {
        throw new ConflictException(this.stalePayload(note));
      }
      const before = note.markdown;
      const markdown = produce(before);
      const parsed = parseNote(markdown);
      const title = (parsed.title ?? note.title).trim() || "Untitled";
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
        { transaction }
      );
      await this.index(note, parsed, transaction);
      await this.recordVersion(note, before, markdown, expectedVersion, thread, user, transaction);
      await this.threadsService.touch(thread.thread, noteId, "patched", transaction);
      return { note, parsed, thread };
    });

    this.embeddingQueue.enqueue(noteId);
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

  async move(
    noteId: string,
    user: AuthUser,
    input: { parentId: string | null; position?: number | null; targetSpaceId?: string | null }
  ): Promise<MoveResult> {
    const note = await this.requireNote(noteId, user, true);
    const targetSpaceId = input.targetSpaceId ?? note.spaceId;
    const crossSpace = targetSpaceId !== note.spaceId;

    // Resolve target space and parent in it.
    let targetSpaceIdResolved = note.spaceId;
    if (crossSpace) {
      const targetSpace = await this.spacesService.assertAccess(targetSpaceId, user.id, true);
      targetSpaceIdResolved = targetSpace.id;
    }
    const parent = input.parentId
      ? await this.requireParent(targetSpaceIdResolved, input.parentId)
      : null;
    if (parent) {
      if (parent.id === note.id) throw new BadRequestException("A note cannot be its own parent");
      const ancestors = await this.ancestorIds(parent.id);
      if (ancestors.includes(note.id)) {
        throw new BadRequestException("Cannot move a note under one of its own descendants");
      }
    }

    // Gather the whole subtree that moves with the note.
    const subtreeIds = await this.descendantIds(note.id);
    const moved = [note.id, ...subtreeIds];

    // Collisions: moved notes whose title matches a sibling already in the target (under the same parent).
    let collisions: { title: string; siblingId: string }[] = [];
    if (moved.length) {
      const movedTitles = await this.notes.findAll({
        where: { id: { [Op.in]: moved } },
        attributes: ["id", "title"],
      });
      const titles = [...new Set(movedTitles.map((n) => n.title.toLowerCase()))];
      if (titles.length) {
        const siblings = await this.notes.findAll({
          where: {
            spaceId: targetSpaceIdResolved,
            parentId: parent ? parent.id : null,
            id: { [Op.notIn]: moved },
          },
          attributes: ["id", "title"],
        });
        const seen = new Set<string>();
        for (const s of siblings) {
          const key = s.title.toLowerCase();
          if (titles.includes(key) && !seen.has(s.id)) {
            seen.add(s.id);
            collisions.push({ title: s.title, siblingId: s.id });
          }
        }
      }
    }

    // Incoming links from the source space for warnings.
    let warnings: string[] = [];
    if (crossSpace && moved.length) {
      const incoming = await this.sequelize.query(
        `SELECT count(*)::int AS cnt FROM note_links l
         JOIN notes f ON f.id = l.from_note_id
         WHERE l.to_note_id IN (:ids) AND f.space_id = :sourceSpace AND f.id NOT IN (:ids)`,
        { type: QueryTypes.SELECT, replacements: { ids: moved, sourceSpace: note.spaceId } }
      ) as { cnt: number }[];
      const count = incoming[0]?.cnt ?? 0;
      if (count > 0) {
        // TODO(wikilinks-spaces): when wikilinks ship, prefix incoming links with the space name
        warnings.push(
          `${count} incoming link(s) from notes in the source space still point to the moved notes; wikilinks may become ambiguous across spaces.`
        );
      }
    }

    await this.sequelize.transaction(async (transaction) => {
      if (crossSpace) {
        // Update spaceId for the entire subtree.
        await this.notes.update(
          { spaceId: targetSpaceIdResolved },
          { where: { id: { [Op.in]: moved } }, transaction, silent: true }
        );
        // Re-index wikilinks for moved notes in the new space.
        for (const id of moved) {
          const n = await this.notes.findByPk(id, { transaction });
          if (n) {
            const parsed = parseNote(n.markdown);
            await this.index(n, parsed, transaction);
          }
        }
      }

      // Reposition siblings in the target space under the new parent.
      const siblings = await this.notes.findAll({
        where: { spaceId: targetSpaceIdResolved, parentId: parent ? parent.id : null, id: { [Op.ne]: note.id } },
        attributes: ["id", "position"],
        order: [
          ["position", "ASC"],
          ["createdAt", "ASC"],
        ],
        transaction,
      });
      const ids = siblings.map((s) => s.id);
      const at = input.position == null ? ids.length : Math.min(Math.max(input.position, 0), ids.length);
      ids.splice(at, 0, note.id);
      for (let i = 0; i < ids.length; i++) {
        await this.notes.update(
          ids[i] === note.id ? { position: i, parentId: parent ? parent.id : null } : { position: i },
          { where: { id: ids[i] }, transaction, silent: true }
        );
      }
    });

    // Enqueue embedding refresh for moved notes (no re-embedding needed, but harmless).
    for (const id of moved) this.embeddingQueue.enqueue(id);

    const dto = await this.get(noteId, user);
    return {
      note: dto,
      moved,
      fromSpace: note.spaceId,
      toSpace: targetSpaceIdResolved,
      collisions,
      warnings,
    };
  }

  /** Collect all descendant ids of a note (breadth-first, cycle-safe). */
  private async descendantIds(noteId: string): Promise<string[]> {
    return collectDescendantIds(noteId, async (id) => {
      const children = await this.notes.findAll({
        where: { parentId: id },
        attributes: ["id"],
      });
      return children.map((c) => c.id);
    });
  }

  /** Children are re-parented to the deleted note's parent; everything else cascades. */
  async delete(noteId: string, user: AuthUser): Promise<void> {
    const note = await this.requireNote(noteId, user, true);
    await this.sequelize.transaction(async (transaction) => {
      await this.notes.update({ parentId: note.parentId }, { where: { parentId: note.id }, transaction, silent: true });
      await note.destroy({ transaction });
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
    return this.toDto(note);
  }

  async toDto(note: Note): Promise<NoteDto> {
    const [backlinks, links, breadcrumbs, children] = await Promise.all([
      this.sequelize.query(
        `SELECT n.id, n.title FROM note_links l JOIN notes n ON n.id = l.from_note_id
         WHERE l.to_note_id = :id ORDER BY lower(n.title)`,
        { type: QueryTypes.SELECT, replacements: { id: note.id } }
      ) as Promise<NoteRef[]>,
      this.sequelize.query(
        `SELECT l.to_note_id AS id, COALESCE(n.title, l.target_title) AS title
         FROM note_links l LEFT JOIN notes n ON n.id = l.to_note_id
         WHERE l.from_note_id = :id ORDER BY lower(l.target_title)`,
        { type: QueryTypes.SELECT, replacements: { id: note.id } }
      ) as Promise<{ id: string | null; title: string }[]>,
      this.breadcrumbs(note),
      this.children(note.id),
    ]);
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
      links,
      breadcrumbs,
      children,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
      updatedByClient: note.updatedByClient,
    };
  }

  toSummary(note: Pick<Note, "id" | "spaceId" | "title" | "parentId" | "position" | "version" | "updatedAt" | "updatedByClient" | "markdown">): NoteSummaryDto {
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
    opts: { q?: string | null; limit?: number; cursor?: string | null } = {}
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
      }))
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
    const segments = needle.split("/").map((s) => s.trim()).filter(Boolean);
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
      { type: QueryTypes.SELECT, replacements: { spaceId, parentId }, transaction }
    )) as { next: number }[];
    return Number(row?.next ?? 0);
  }

  /** Wikilinks + search chunks for a freshly parsed note; runs inside the write transaction. */
  private async index(note: Note, parsed: ParsedNote, transaction: Transaction): Promise<void> {
    // Outgoing links: resolve by title within the space (case-insensitive).
    await this.links.destroy({ where: { fromNoteId: note.id }, transaction });
    const titles = [...new Set(parsed.wikilinks.map(normalizeWikilink).filter(Boolean))];
    for (const targetTitle of titles) {
      const target = await this.notes.findOne({
        where: {
          spaceId: note.spaceId,
          [Op.and]: [Sequelize.where(Sequelize.fn("lower", Sequelize.col("title")), targetTitle.toLowerCase())],
        },
        attributes: ["id"],
        transaction,
      });
      await this.links.create(
        { fromNoteId: note.id, targetTitle: targetTitle.slice(0, 255), toNoteId: target?.id ?? null },
        { transaction }
      );
    }
    // Incoming links: resolve dangling links that now match this title, unlink ones that no longer do.
    await this.sequelize.query(
      `UPDATE note_links SET to_note_id = NULL WHERE to_note_id = :id AND lower(target_title) <> lower(:title)`,
      { replacements: { id: note.id, title: note.title }, transaction }
    );
    await this.sequelize.query(
      `UPDATE note_links l SET to_note_id = :id FROM notes f
       WHERE l.from_note_id = f.id AND f.space_id = :spaceId AND f.id <> :id
         AND l.to_note_id IS NULL AND lower(l.target_title) = lower(:title)`,
      { replacements: { id: note.id, spaceId: note.spaceId, title: note.title }, transaction }
    );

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
    transaction: Transaction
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
      { transaction }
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

/**
 * BFS over a tree using a callback to get children; returns all non-root ids
 * reachable from rootId, excluding rootId itself. Cycle-safe.
 */
export async function collectDescendantIds(
  rootId: string,
  getChildren: (id: string) => Promise<string[]>
): Promise<string[]> {
  const result: string[] = [];
  const queue = [rootId];
  const seen = new Set<string>([rootId]);
  while (queue.length) {
    const current = queue.shift()!;
    const children = await getChildren(current);
    for (const c of children) {
      if (!seen.has(c)) {
        seen.add(c);
        result.push(c);
        queue.push(c);
      }
    }
  }
  return result;
}

export function buildTree(
  rows: { id: string; title: string; parentId: string | null; position: number; updatedAt: string }[]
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
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}
