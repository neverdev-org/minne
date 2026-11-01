import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { randomBytes } from "crypto";
import { Op } from "sequelize";
import { User } from "../auth/user.model";
import type { AuthUser } from "../auth/auth-user";
import { ApiToken, hashApiToken } from "./api-token.model";
import { ApiTokenDto, CreatedApiTokenDto } from "./dto/api-token.dto";

export const TOKEN_PREFIX = "mn_";

/** Usage-stamp throttle: at most one write per token per minute. */
const LAST_USED_STAMP_INTERVAL_MS = 60_000;

@Injectable()
export class ApiTokensService {
  private readonly logger = new Logger(ApiTokensService.name);

  constructor(@InjectModel(ApiToken) private readonly model: typeof ApiToken) {}

  /**
   * Resolve an API token (personal or OAuth-issued) to its owner plus client
   * provenance. Hash-only, uncached: revocation applies on the next request.
   */
  async authenticate(plaintext: string): Promise<AuthUser | null> {
    const record = await this.model.findOne({
      where: {
        tokenHash: hashApiToken(plaintext),
        revokedAt: null,
        [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }],
      },
      include: [{ model: User, attributes: ["id", "username"] }],
    });
    if (!record || !record.user) return null;

    const lastUsed = record.lastUsedAt ? record.lastUsedAt.getTime() : 0;
    if (Date.now() - lastUsed >= LAST_USED_STAMP_INTERVAL_MS) {
      // Best-effort usage stamp; `silent` keeps updated_at untouched.
      record
        .update({ lastUsedAt: new Date() }, { silent: true })
        .catch((error: unknown) =>
          this.logger.error(`Failed to stamp API token ${record.id}: ${String(error)}`)
        );
    }

    if (record.kind === "oauth") {
      return {
        id: record.userId,
        username: record.user.username,
        clientId: record.clientId ?? `oauth:${record.id}`,
        clientName: record.clientName ?? record.name,
        tokenKind: "oauth",
      };
    }
    return {
      id: record.userId,
      username: record.user.username,
      clientId: `pat:${record.id}`,
      clientName: record.name,
      tokenKind: "pat",
    };
  }

  /** Mint a personal token. The plaintext is returned exactly once. */
  async create(userId: string, name: string): Promise<CreatedApiTokenDto> {
    const plaintext = TOKEN_PREFIX + randomBytes(32).toString("base64url");
    const record = await this.model.create({ userId, name, tokenHash: hashApiToken(plaintext), kind: "pat" });
    this.logger.log(`API token created: ${record.id} (user ${userId})`);
    return { token: this.toDto(record), plaintext };
  }

  async list(userId: string): Promise<ApiTokenDto[]> {
    const tokens = await this.model.findAll({ where: { userId }, order: [["createdAt", "DESC"]] });
    return tokens.map((t) => this.toDto(t));
  }

  /** Soft-revoke a token owned by the user. Idempotent. */
  async revoke(id: string, userId: string): Promise<void> {
    const record = await this.model.findOne({ where: { id, userId } });
    if (!record) throw new NotFoundException(`API token ${id} not found`);
    if (!record.revokedAt) {
      await record.update({ revokedAt: new Date() });
      this.logger.log(`API token revoked: ${id} (user ${userId})`);
    }
  }

  private toDto(record: ApiToken): ApiTokenDto {
    return {
      id: record.id,
      name: record.name,
      kind: record.kind,
      clientName: record.clientName ?? null,
      lastUsedAt: record.lastUsedAt ? record.lastUsedAt.toISOString() : null,
      revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
      expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
    };
  }
}
