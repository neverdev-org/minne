import { GoneException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import type { Sequelize } from "sequelize";
import type { AuthUser } from "../auth/auth-user";
import type { ConfigService } from "../config/config.service";
import { Note } from "../notes/note.model";
import type { NotesService } from "../notes/notes.service";
import { ShareLink } from "./share-link.model";
import { generateShareToken, hashShareToken, isPlausibleShareToken } from "./share-token";

export interface ShareDto {
  id: string;
  noteId: string;
  oneTime: boolean;
  expiresAt: string | null;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  /** Only present on creation: the token is never stored. */
  url?: string;
}

export interface SharedNotePayload {
  note: { title: string; blocks: Note["blocks"]; outline: Note["outline"]; updatedAt: string };
  oneTime: boolean;
  expiresAt: string | null;
}

@Injectable()
export class SharesService {
  constructor(
    @InjectModel(ShareLink) private readonly shares: typeof ShareLink,
    @InjectModel(Note) private readonly notes: typeof Note,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly notesService: NotesService,
    private readonly config: ConfigService,
  ) {}

  async create(
    noteId: string,
    user: AuthUser,
    input: { oneTime?: boolean; expiresInHours?: number },
  ): Promise<ShareDto> {
    await this.notesService.requireNote(noteId, user);
    const token = generateShareToken();
    const share = await this.shares.create({
      noteId,
      createdBy: user.id,
      tokenHash: hashShareToken(token),
      oneTime: !!input.oneTime,
      expiresAt: input.expiresInHours ? new Date(Date.now() + input.expiresInHours * 3_600_000) : null,
    });
    return { ...this.toDto(share), url: `${this.config.frontendBaseUrl}/s/${token}` };
  }

  async list(noteId: string, user: AuthUser): Promise<ShareDto[]> {
    await this.notesService.requireNote(noteId, user);
    const rows = await this.shares.findAll({ where: { noteId }, order: [["createdAt", "DESC"]] });
    return rows.map((s) => this.toDto(s));
  }

  async revoke(shareId: string, user: AuthUser): Promise<void> {
    const share = await this.shares.findByPk(shareId);
    if (!share) throw new NotFoundException(`Share ${shareId} not found`);
    await this.notesService.requireNote(share.noteId, user, true);
    if (!share.revokedAt) await share.update({ revokedAt: new Date() });
  }

  /**
   * Public read. One-time links burn on the first successful read: the row is
   * locked inside a transaction so two concurrent readers cannot both succeed.
   * Unknown / revoked → 404; expired or already used → 410.
   */
  async resolvePublic(token: string): Promise<SharedNotePayload> {
    if (!isPlausibleShareToken(token)) throw new NotFoundException("Share link not found");
    const tokenHash = hashShareToken(token);
    return this.sequelize.transaction(async (transaction) => {
      const share = await this.shares.findOne({ where: { tokenHash }, transaction, lock: transaction.LOCK.UPDATE });
      if (!share || share.revokedAt) throw new NotFoundException("Share link not found");
      if (share.expiresAt && share.expiresAt.getTime() <= Date.now()) throw new GoneException("Share link has expired");
      if (share.oneTime && share.usedAt) throw new GoneException("Share link has already been used");
      const note = await this.notes.findByPk(share.noteId, { transaction });
      if (!note) throw new NotFoundException("Share link not found");
      if (share.oneTime) await share.update({ usedAt: new Date() }, { transaction });
      return {
        note: {
          title: note.title,
          blocks: note.blocks,
          outline: note.outline,
          updatedAt: note.updatedAt.toISOString(),
        },
        oneTime: share.oneTime,
        expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      };
    });
  }

  private toDto(share: ShareLink): ShareDto {
    return {
      id: share.id,
      noteId: share.noteId,
      oneTime: share.oneTime,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      usedAt: share.usedAt ? share.usedAt.toISOString() : null,
      revokedAt: share.revokedAt ? share.revokedAt.toISOString() : null,
      createdAt: share.createdAt.toISOString(),
    };
  }
}
