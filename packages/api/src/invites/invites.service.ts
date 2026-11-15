import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { User } from "../auth/user.model";
import type { ConfigService } from "../config/config.service";
import type { CreateInviteDto } from "./dto/create-invite.dto";
import { Invite, InviteUse } from "./invite.model";
import {
  DEFAULT_INVITE_DAYS,
  generateInviteToken,
  hashInviteToken,
  inviteStatus,
  type InviteStatus,
  isPlausibleInviteToken,
} from "./invite-rules";

export interface InviteDto {
  id: string;
  note: string | null;
  email: string | null;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revokedAt: string | null;
  createdAt: string;
  status: InviteStatus;
  createdBy: { id: string; username: string; displayName: string | null } | null;
  usedBy: Array<{ id: string; username: string; displayName: string | null; usedAt: string }>;
}

/** What the public invite page may know: enough to say who invited you, nothing to enumerate. */
export interface PublicInviteDto {
  status: InviteStatus | "invalid";
  invitedBy: string | null;
  emailLocked: boolean;
  expiresAt: string | null;
}

@Injectable()
export class InvitesService {
  private readonly logger = new Logger(InvitesService.name);

  constructor(
    @InjectModel(Invite) private readonly invites: typeof Invite,
    private readonly config: ConfigService,
  ) {}

  /** The plaintext token exists only in the returned URL; Minne keeps its hash. */
  async create(adminId: string, dto: CreateInviteDto): Promise<{ invite: InviteDto; token: string; url: string }> {
    const token = generateInviteToken();
    const days = dto.expiresInDays ?? DEFAULT_INVITE_DAYS;
    const invite = await this.invites.create({
      tokenHash: hashInviteToken(token),
      createdBy: adminId,
      note: dto.note?.trim() || null,
      email: dto.email?.trim().toLowerCase() || null,
      expiresAt: new Date(Date.now() + days * 86_400_000),
      maxUses: dto.maxUses ?? 1,
      uses: 0,
    });
    this.logger.log(
      `Invite created: ${invite.id} by user ${adminId} (max ${invite.maxUses} use(s), expires ${invite.expiresAt.toISOString()}${invite.email ? ", email-locked" : ""})`,
    );
    const full = await this.findWithUses(invite.id);
    return { invite: this.toDto(full!), token, url: `${this.config.frontendBaseUrl}/invite/${token}` };
  }

  async list(): Promise<InviteDto[]> {
    const rows = await this.invites.findAll({
      include: this.includes(),
      order: [["createdAt", "DESC"]],
    });
    return rows.map((r) => this.toDto(r));
  }

  async revoke(adminId: string, id: string): Promise<InviteDto> {
    const invite = await this.invites.findByPk(id);
    if (!invite) throw new NotFoundException("Invite not found");
    if (!invite.revokedAt) {
      await invite.update({ revokedAt: new Date() });
      this.logger.log(`Invite revoked: ${id} by user ${adminId}`);
    }
    return this.toDto((await this.findWithUses(id))!);
  }

  /** Public lookup for `/invite/<token>`. Unknown and malformed tokens look the same. */
  async lookup(token: string): Promise<PublicInviteDto> {
    const invalid: PublicInviteDto = { status: "invalid", invitedBy: null, emailLocked: false, expiresAt: null };
    if (!isPlausibleInviteToken(token)) return invalid;
    const invite = await this.invites.findOne({
      where: { tokenHash: hashInviteToken(token) },
      include: [{ model: User, as: "creator", attributes: ["username", "displayName"] }],
    });
    if (!invite) return invalid;
    return {
      status: inviteStatus(invite),
      invitedBy: invite.creator ? invite.creator.displayName || invite.creator.username : null,
      emailLocked: !!invite.email,
      expiresAt: invite.expiresAt.toISOString(),
    };
  }

  private includes() {
    return [
      { model: User, as: "creator", attributes: ["id", "username", "displayName"] },
      {
        model: InviteUse,
        as: "useRows",
        include: [{ model: User, as: "user", attributes: ["id", "username", "displayName"] }],
      },
    ];
  }

  private findWithUses(id: string): Promise<Invite | null> {
    return this.invites.findByPk(id, { include: this.includes() });
  }

  private toDto(r: Invite): InviteDto {
    return {
      id: r.id,
      note: r.note,
      email: r.email,
      expiresAt: r.expiresAt.toISOString(),
      maxUses: r.maxUses,
      uses: r.uses,
      revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      status: inviteStatus(r),
      createdBy: r.creator
        ? { id: r.creator.id, username: r.creator.username, displayName: r.creator.displayName }
        : null,
      usedBy: (r.useRows ?? []).map((u) => ({
        id: u.userId,
        username: u.user?.username ?? "(deleted)",
        displayName: u.user?.displayName ?? null,
        usedAt: u.usedAt.toISOString(),
      })),
    };
  }
}
