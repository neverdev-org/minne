import {
  BelongsTo,
  Column,
  CreatedAt,
  DataType,
  ForeignKey,
  HasMany,
  Model,
  Table,
  UpdatedAt,
} from "sequelize-typescript";
import { User } from "../auth/user.model";

/**
 * A link that lets someone create an account. Only the sha256 of the token is
 * stored; the plaintext is shown once to the admin who made it. `spaceId` and
 * `role` are reserved for inviting straight into a shared space (unused).
 */
@Table({ tableName: "invites", underscored: true })
export class Invite extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @Column({ type: DataType.STRING(64), allowNull: false, unique: true })
  declare tokenHash: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false, field: "created_by" })
  declare createdBy: string;

  @BelongsTo(() => User, { foreignKey: "createdBy", onDelete: "CASCADE" })
  declare creator?: User;

  @Column({ type: DataType.STRING, allowNull: true })
  declare note: string | null;

  /** When set, the login's email must match (case-insensitive). */
  @Column({ type: DataType.STRING, allowNull: true })
  declare email: string | null;

  @Column({ type: DataType.DATE, allowNull: false })
  declare expiresAt: Date;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 1 })
  declare maxUses: number;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare uses: number;

  @Column({ type: DataType.DATE, allowNull: true })
  declare revokedAt: Date | null;

  /** Reserved: invite into a shared space with a role. Not used yet. */
  @Column({ type: DataType.UUID, allowNull: true })
  declare spaceId: string | null;

  @Column({ type: DataType.STRING, allowNull: true })
  declare role: string | null;

  @HasMany(() => InviteUse)
  declare useRows?: InviteUse[];

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}

@Table({ tableName: "invite_uses", underscored: true, timestamps: false })
export class InviteUse extends Model {
  @ForeignKey(() => Invite)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare inviteId: string;

  @BelongsTo(() => Invite, { onDelete: "CASCADE" })
  declare invite?: Invite;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare userId: string;

  @BelongsTo(() => User, { onDelete: "CASCADE" })
  declare user?: User;

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare usedAt: Date;
}
