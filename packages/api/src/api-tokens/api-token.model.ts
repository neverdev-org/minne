import { createHash } from "crypto";
import {
  BelongsTo,
  Column,
  CreatedAt,
  DataType,
  ForeignKey,
  Model,
  Table,
  UpdatedAt,
} from "sequelize-typescript";
import { User } from "../auth/user.model";

/** sha256 (hex) of a plaintext API token — the only form ever stored. */
export function hashApiToken(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

@Table({ tableName: "api_tokens", underscored: true })
export class ApiToken extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false })
  declare userId: string;

  @BelongsTo(() => User)
  declare user: User;

  @Column({ type: DataType.STRING, allowNull: false })
  declare name: string;

  @Column({ type: DataType.STRING, allowNull: false, unique: true })
  declare tokenHash: string;

  /** "pat" (user-minted) | "oauth" (issued by the OAuth authorization server). */
  @Column({ type: DataType.STRING, allowNull: false, defaultValue: "pat" })
  declare kind: string;

  /** OAuth client that received this grant (oauth tokens only). */
  @Column({ type: DataType.STRING, allowNull: true })
  declare clientId: string | null;

  @Column({ type: DataType.STRING, allowNull: true })
  declare clientName: string | null;

  /** Expiry (oauth tokens only); personal access tokens never expire. */
  @Column({ type: DataType.DATE, allowNull: true })
  declare expiresAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare lastUsedAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare revokedAt: Date | null;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
