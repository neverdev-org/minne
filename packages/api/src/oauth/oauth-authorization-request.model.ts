import { Column, CreatedAt, DataType, Model, Table, UpdatedAt } from "sequelize-typescript";

/**
 * A transient authorization request persisted so the SPA consent page can
 * fetch it and the user can Allow / Deny.
 */
@Table({ tableName: "oauth_authorization_requests", underscored: true })
export class OAuthAuthorizationRequest extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare clientId: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare redirectUri: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare codeChallenge: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare state: string | null;

  @Column({ type: DataType.JSONB, allowNull: false, defaultValue: [] })
  declare scopes: string[];

  @Column({ type: DataType.UUID, allowNull: true })
  declare userId: string | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare decidedAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: false })
  declare expiresAt: Date;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
