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

  /** "dev" (AUTH_MODE=dev fixed user) | "github" */
  @Column({ type: DataType.STRING, allowNull: false, defaultValue: "dev" })
  declare authProvider: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare providerId: string | null;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare isAdmin: boolean;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
