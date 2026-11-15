import { createHash } from "node:crypto";
import { Column, CreatedAt, DataType, ForeignKey, Model, Table } from "sequelize-typescript";
import { User } from "../auth/user.model";

/** sha256 (hex) of a plaintext authorization code — the only form stored. */
export function hashCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/**
 * A single-use PKCE authorization code issued at consent and redeemed at the
 * token endpoint. Redemption sets `usedAt` inside the transaction that mints
 * the access token.
 */
@Table({ tableName: "oauth_authorization_codes", underscored: true, updatedAt: false })
export class OAuthAuthorizationCode extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @Column({ type: DataType.STRING, allowNull: false, unique: true })
  declare codeHash: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare clientId: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false })
  declare userId: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare redirectUri: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare codeChallenge: string;

  @Column({ type: DataType.JSONB, allowNull: false, defaultValue: [] })
  declare scopes: string[];

  @Column({ type: DataType.DATE, allowNull: false })
  declare expiresAt: Date;

  @Column({ type: DataType.DATE, allowNull: true })
  declare usedAt: Date | null;

  @CreatedAt
  declare createdAt: Date;
}
