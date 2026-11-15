import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Op, QueryTypes, type Sequelize, type Transaction } from "sequelize";
import type { AuthUser } from "../auth/auth-user";
import type { SpacesService } from "../spaces/spaces.service";
import { Thread } from "./thread.model";
import { type ThreadAction, ThreadNote } from "./thread-note.model";
import { canJoinImplicitly, deriveThreadTitle } from "./thread-window";

export interface ThreadNoteRef {
  id: string;
  title: string;
  updatedAt: string;
  actions: { action: ThreadAction; at: string }[];
}

export interface ThreadDto {
  id: string;
  spaceId: string;
  userId: string;
  clientId: string;
  clientName: string;
  /** Stored title, or one derived from the notes touched when `named` is false. */
  title: string;
  named: boolean;
  summary: string | null;
  decisions: unknown[] | null;
  startedAt: string;
  lastWriteAt: string;
  notes: ThreadNoteRef[];
}

export interface ThreadResolution {
  thread: Thread;
  created: boolean;
}

interface ThreadNoteRow {
  thread_id: string;
  note_id: string;
  title: string;
  updated_at: Date;
  action: ThreadAction;
  at: Date;
}

@Injectable()
export class ThreadsService {
  constructor(
    @InjectModel(Thread) private readonly threads: typeof Thread,
    @InjectModel(ThreadNote) private readonly threadNotes: typeof ThreadNote,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly spacesService: SpacesService,
  ) {}

  /**
   * Thread rules (CLAUDE.md): an explicit `thread` must belong to the caller and
   * claims the thread; without one, reuse the caller's most recent *unclaimed*
   * thread from the same client *and the same MCP session* when its last write is
   * within 30 minutes, else start a new one in `spaceId`. Clients that send no
   * session id (web, raw HTTP) group by client alone. See `canJoinImplicitly`.
   */
  async resolve(
    user: AuthUser,
    spaceId: string,
    threadId?: string | null,
    transaction?: Transaction,
  ): Promise<ThreadResolution> {
    if (threadId) {
      const thread = await this.threads.findOne({ where: { id: threadId, userId: user.id }, transaction });
      if (!thread) throw new NotFoundException(`Thread ${threadId} not found`);
      if (!thread.claimedAt) await thread.update({ claimedAt: new Date() }, { transaction });
      return { thread, created: false };
    }
    const latest = await this.threads.findOne({
      where: { userId: user.id, clientId: user.clientId, sessionKey: user.sessionKey ?? null, claimedAt: null },
      order: [["lastWriteAt", "DESC"]],
      transaction,
    });
    if (latest && canJoinImplicitly(latest)) {
      return { thread: latest, created: false };
    }
    // Inside the caller's transaction when given: a write that fails afterwards must not
    // leave an empty thread behind.
    const thread = await this.threads.create(
      {
        spaceId,
        userId: user.id,
        clientId: user.clientId,
        clientName: user.clientName,
        sessionKey: user.sessionKey ?? null,
        startedAt: new Date(),
        lastWriteAt: new Date(),
      },
      { transaction },
    );
    return { thread, created: true };
  }

  /** Record that a note was touched; writes also move `lastWriteAt`. */
  async touch(thread: Thread, noteId: string, action: ThreadAction, transaction?: Transaction): Promise<void> {
    const now = new Date();
    await this.sequelize.query(
      `INSERT INTO thread_notes (thread_id, note_id, action, at) VALUES (:threadId, :noteId, :action, :at)
       ON CONFLICT (thread_id, note_id, action) DO UPDATE SET at = EXCLUDED.at`,
      { replacements: { threadId: thread.id, noteId, action, at: now }, transaction },
    );
    if (action !== "read") {
      await thread.update({ lastWriteAt: now }, { transaction });
    }
  }

  async list(
    user: AuthUser,
    opts: { spaceId?: string | null; limit?: number; cursor?: string | null } = {},
  ): Promise<ThreadDto[]> {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const spaceIds = opts.spaceId ? [opts.spaceId] : await this.spacesService.accessibleSpaceIds(user.id);
    if (opts.spaceId) await this.spacesService.assertAccess(opts.spaceId, user.id);

    const where: Record<string | symbol, unknown> = { spaceId: { [Op.in]: spaceIds } };
    const cursor = decodeCursor(opts.cursor);
    if (cursor) {
      where[Op.or as unknown as string] = [
        { lastWriteAt: { [Op.lt]: cursor.at } },
        { lastWriteAt: cursor.at, id: { [Op.lt]: cursor.id } },
      ];
    }
    const rows = await this.threads.findAll({
      where,
      order: [
        ["lastWriteAt", "DESC"],
        ["id", "DESC"],
      ],
      limit,
    });
    return this.toDtos(rows);
  }

  async get(user: AuthUser, id: string): Promise<ThreadDto> {
    const thread = await this.threads.findByPk(id);
    if (!thread) throw new NotFoundException(`Thread ${id} not found`);
    await this.spacesService.assertAccess(thread.spaceId, user.id);
    const [dto] = await this.toDtos([thread]);
    return dto;
  }

  /** `save_thread`: title/summary/decisions on a thread the caller owns. */
  async update(
    user: AuthUser,
    id: string,
    patch: { title?: string | null; summary?: string | null; decisions?: unknown[] | null },
  ): Promise<ThreadDto> {
    const thread = await this.threads.findOne({ where: { id, userId: user.id } });
    if (!thread) throw new NotFoundException(`Thread ${id} not found`);
    const changes: Record<string, unknown> = {};
    if (patch.title !== undefined) changes.title = patch.title?.trim() || null;
    if (patch.summary !== undefined) changes.summary = patch.summary?.trim() || null;
    if (patch.decisions !== undefined) changes.decisions = patch.decisions;
    if (Object.keys(changes).length) await thread.update(changes);
    const [dto] = await this.toDtos([thread]);
    return dto;
  }

  /**
   * Take a note out of a thread, optionally into another one the caller owns.
   * Fixes mis-grouped conversations after the fact. A source thread left with no
   * notes and no title is deleted; the result says so.
   */
  async moveNote(
    user: AuthUser,
    threadId: string,
    noteId: string,
    toThreadId: string | null,
  ): Promise<{ sourceDeleted: boolean; thread: ThreadDto | null; target: ThreadDto | null }> {
    const source = await this.threads.findOne({ where: { id: threadId, userId: user.id } });
    if (!source) throw new NotFoundException(`Thread ${threadId} not found`);
    const target = toThreadId ? await this.threads.findOne({ where: { id: toThreadId, userId: user.id } }) : null;
    if (toThreadId && !target) throw new NotFoundException(`Thread ${toThreadId} not found`);
    if (target && target.id === source.id) throw new BadRequestException("Source and target thread are the same");

    const sourceDeleted = await this.sequelize.transaction(async (transaction) => {
      const rows = await this.threadNotes.findAll({ where: { threadId: source.id, noteId }, transaction });
      if (rows.length === 0) throw new NotFoundException(`Note ${noteId} is not in thread ${threadId}`);
      if (target) {
        for (const row of rows) {
          await this.sequelize.query(
            `INSERT INTO thread_notes (thread_id, note_id, action, at) VALUES (:threadId, :noteId, :action, :at)
             ON CONFLICT (thread_id, note_id, action) DO UPDATE SET at = LEAST(thread_notes.at, EXCLUDED.at)`,
            { replacements: { threadId: target.id, noteId, action: row.action, at: row.at }, transaction },
          );
        }
        const latestWrite = rows.filter((r) => r.action !== "read").map((r) => r.at.getTime());
        if (latestWrite.length && Math.max(...latestWrite) > target.lastWriteAt.getTime()) {
          await target.update({ lastWriteAt: new Date(Math.max(...latestWrite)) }, { transaction });
        }
      }
      await this.threadNotes.destroy({ where: { threadId: source.id, noteId }, transaction });
      const remaining = await this.threadNotes.count({ where: { threadId: source.id }, transaction });
      if (remaining === 0 && !source.title) {
        await source.destroy({ transaction });
        return true;
      }
      return false;
    });

    const [thread] = sourceDeleted ? [null] : await this.toDtos([source]);
    const [targetDto] = target ? await this.toDtos([target]) : [null];
    return { sourceDeleted, thread: thread ?? null, target: targetDto ?? null };
  }

  async toDtos(threads: Thread[]): Promise<ThreadDto[]> {
    if (threads.length === 0) return [];
    const rows = (await this.sequelize.query(
      `SELECT tn.thread_id, tn.note_id, n.title, n.updated_at, tn.action, tn.at
       FROM thread_notes tn JOIN notes n ON n.id = tn.note_id
       WHERE tn.thread_id IN (:ids)
       ORDER BY tn.at ASC`,
      { type: QueryTypes.SELECT, replacements: { ids: threads.map((t) => t.id) } },
    )) as ThreadNoteRow[];

    const byThread = new Map<string, Map<string, ThreadNoteRef>>();
    for (const row of rows) {
      let notes = byThread.get(row.thread_id);
      if (!notes) {
        notes = new Map();
        byThread.set(row.thread_id, notes);
      }
      let ref = notes.get(row.note_id);
      if (!ref) {
        ref = { id: row.note_id, title: row.title, updatedAt: new Date(row.updated_at).toISOString(), actions: [] };
        notes.set(row.note_id, ref);
      }
      ref.actions.push({ action: row.action, at: new Date(row.at).toISOString() });
    }

    return threads.map((t) => {
      const notes = [...(byThread.get(t.id)?.values() ?? [])];
      return {
        id: t.id,
        spaceId: t.spaceId,
        userId: t.userId,
        clientId: t.clientId,
        clientName: t.clientName,
        title: t.title ?? deriveThreadTitle(t.clientName, t.lastWriteAt),
        named: !!t.title,
        summary: t.summary ?? null,
        decisions: t.decisions ?? null,
        startedAt: t.startedAt.toISOString(),
        lastWriteAt: t.lastWriteAt.toISOString(),
        notes,
      };
    });
  }
}

export function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.toISOString()}|${id}`).toString("base64url");
}

export function decodeCursor(cursor?: string | null): { at: Date; id: string } | null {
  if (!cursor) return null;
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.indexOf("|");
  if (sep < 0) return null;
  const at = new Date(raw.slice(0, sep));
  const id = raw.slice(sep + 1);
  return Number.isNaN(at.getTime()) || !id ? null : { at, id };
}
