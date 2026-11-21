import { Injectable } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { QueryTypes, Sequelize } from "sequelize";
import type { AuthUser } from "../auth/auth-user";
import { SpacesService } from "../spaces/spaces.service";
import { mergeActivity, type ActivityEvent, type ActivityKind, type ActivityRow } from "./activity-merge";

/** Raw rows are merged per (note, actor, day), so the window is wider than the limit. */
const RAW_WINDOW_FACTOR = 8;
const RAW_WINDOW_MAX = 500;
const DEFAULT_LIMIT = 40;

export interface ActivityPage {
  events: ActivityEvent[];
  /** ISO time to pass as `before` for the next page, or null when this was the last one. */
  next: string | null;
}

@Injectable()
export class ActivityService {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly spacesService: SpacesService,
  ) {}

  /**
   * "Who wrote what, day by day", newest first. Sources: `thread_notes` for MCP
   * clients (created/patched/moved — the thread carries the client), `note_versions`
   * with client `web` for web edits (versions merge fast consecutive saves, and
   * only versions say who the person was), and `thread_notes` moved rows for web
   * moves too, and `note_versions` with client `system: onboarding` for the notes
   * Minne seeds into a new account (actor "Minne"; link rewrites from rename/move
   * stay out of the feed). Reads are never shown. Deletions cascade their rows away, so the
   * feed cannot report them yet (`deleted` exists in the shape for later).
   */
  async list(
    user: AuthUser,
    opts: { spaceId?: string | null; limit?: number; before?: string | null } = {},
  ): Promise<ActivityPage> {
    const limit = Math.min(Math.max(opts.limit ?? DEFAULT_LIMIT, 1), 200);
    const spaceIds = opts.spaceId ? [opts.spaceId] : await this.spacesService.accessibleSpaceIds(user.id);
    if (opts.spaceId) await this.spacesService.assertAccess(opts.spaceId, user.id);
    if (spaceIds.length === 0) return { events: [], next: null };
    const before = opts.before && !Number.isNaN(new Date(opts.before).getTime()) ? new Date(opts.before) : null;
    const rawLimit = Math.min(limit * RAW_WINDOW_FACTOR, RAW_WINDOW_MAX);

    const rows = (await this.sequelize.query(
      `SELECT kind, at, "noteId", "noteTitle", "spaceId", "spaceName", "actorKind", "actorId", "actorName", "threadId"
       FROM (
         SELECT tn.action::text AS kind, tn.at AS at, n.id AS "noteId", n.title AS "noteTitle",
                n.space_id AS "spaceId", s.name AS "spaceName",
                CASE WHEN t.client_id = 'web' THEN 'web' ELSE 'client' END AS "actorKind",
                CASE WHEN t.client_id = 'web' THEN t.user_id::text ELSE t.client_id END AS "actorId",
                CASE WHEN t.client_id = 'web' THEN COALESCE(u.display_name, u.username, 'You') ELSE t.client_name END AS "actorName",
                t.id::text AS "threadId"
         FROM thread_notes tn
         JOIN threads t ON t.id = tn.thread_id
         JOIN notes n ON n.id = tn.note_id
         JOIN spaces s ON s.id = n.space_id
         LEFT JOIN users u ON u.id = t.user_id
         WHERE tn.action IN ('created', 'patched', 'moved')
           AND NOT (t.client_id = 'web' AND tn.action <> 'moved')
         UNION ALL
         SELECT CASE WHEN nv.base_version = 0 THEN 'created' ELSE 'patched' END AS kind,
                nv.created_at AS at, n.id AS "noteId", n.title AS "noteTitle",
                n.space_id AS "spaceId", s.name AS "spaceName",
                'web' AS "actorKind", COALESCE(nv.user_id::text, 'web') AS "actorId",
                COALESCE(u.display_name, u.username, 'You') AS "actorName",
                nv.thread_id::text AS "threadId"
         FROM note_versions nv
         JOIN notes n ON n.id = nv.note_id
         JOIN spaces s ON s.id = n.space_id
         LEFT JOIN users u ON u.id = nv.user_id
         WHERE nv.client_id = 'web'
         UNION ALL
         SELECT CASE WHEN nv.base_version = 0 THEN 'created' ELSE 'patched' END AS kind,
                nv.created_at AS at, n.id AS "noteId", n.title AS "noteTitle",
                n.space_id AS "spaceId", s.name AS "spaceName",
                'client' AS "actorKind", nv.client_id AS "actorId",
                'Minne' AS "actorName",
                NULL::text AS "threadId"
         FROM note_versions nv
         JOIN notes n ON n.id = nv.note_id
         JOIN spaces s ON s.id = n.space_id
         WHERE nv.client_id = 'system: onboarding'
       ) e
       WHERE e."spaceId" IN (:spaceIds)
         ${before ? "AND e.at < :before" : ""}
       ORDER BY e.at DESC, e."noteId" DESC
       LIMIT :rawLimit`,
      {
        type: QueryTypes.SELECT,
        replacements: { spaceIds, before, rawLimit },
      },
    )) as (Omit<ActivityRow, "at" | "kind"> & { at: Date; kind: ActivityKind })[];

    const raw: ActivityRow[] = rows.map((r) => ({
      kind: r.kind,
      at: new Date(r.at).toISOString(),
      noteId: r.noteId,
      noteTitle: r.noteTitle,
      spaceId: r.spaceId,
      spaceName: r.spaceName,
      actorKind: r.actorKind,
      actorId: r.actorId,
      actorName: r.actorName,
      threadId: r.threadId,
    }));
    const events = mergeActivity(raw, limit);
    // A full raw window means the merge may have more to give; page from the last shown line.
    const next = rows.length >= rawLimit && events.length > 0 ? events[events.length - 1].at : null;
    return { events, next };
  }
}
