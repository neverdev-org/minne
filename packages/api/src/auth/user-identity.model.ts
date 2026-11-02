import { BelongsTo, Column, CreatedAt, DataType, ForeignKey, Model, Table, UpdatedAt } from "sequelize-typescript";
import { User } from "./user.model";

/**
 * One external login attached to a user. A user can have several (GitHub and
 * Matrix), which is what lets the same person sign in either way. The
 * (provider, issuer, provider_id) triple is unique: an identity belongs to one
 * account. `issuer` is "github.com" for GitHub and the issuer URL for OIDC, so a
 * changed OIDC issuer does not silently alias subjects from the old one.
 */
@Table({ tableName: "user_identities", underscored: true })
export class UserIdentity extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false })
  declare userId: string;

  @BelongsTo(() => User, { onDelete: "CASCADE" })
  declare user?: User;

  /** "github" | "oidc" */
  @Column({ type: DataType.STRING, allowNull: false })
  declare provider: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare issuer: string;

  /** Stable id at the provider: GitHub numeric id, OIDC `sub`. */
  @Column({ type: DataType.STRING, allowNull: false })
  declare providerId: string;

  /** Human-readable handle at the provider: GitHub login, OIDC preferred_username. */
  @Column({ type: DataType.STRING, allowNull: true })
  declare login: string | null;

  @Column({ type: DataType.STRING, allowNull: true })
  declare email: string | null;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
