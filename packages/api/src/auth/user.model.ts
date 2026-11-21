import { Column, CreatedAt, DataType, Model, Table, UpdatedAt } from "sequelize-typescript";

@Table({ tableName: "users", underscored: true })
export class User extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @Column({ type: DataType.STRING, allowNull: false, unique: true })
  declare username: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare displayName: string | null;

  @Column({ type: DataType.STRING, allowNull: true })
  declare avatarUrl: string | null;

  /** How the account was created: "dev", "github" or the OIDC issuer host. Logins live in user_identities. */
  @Column({ type: DataType.STRING, allowNull: false, defaultValue: "dev" })
  declare authProvider: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare providerId: string | null;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare isAdmin: boolean;

  /** Set when an admin disabled the account: no sign-in, no sessions, tokens revoked. */
  @Column({ type: DataType.DATE, allowNull: true })
  declare disabledAt: Date | null;

  /** How the user wants notes written and kept, everywhere. Web app only (never MCP); sent in the MCP instructions. */
  @Column({ type: DataType.TEXT, allowNull: true })
  declare writingPreferences: string | null;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
