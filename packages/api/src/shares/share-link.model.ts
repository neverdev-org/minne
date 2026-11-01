import { Column, CreatedAt, DataType, ForeignKey, Model, Table, UpdatedAt } from "sequelize-typescript";
import { Note } from "../notes/note.model";
import { User } from "../auth/user.model";

@Table({ tableName: "share_links", underscored: true })
export class ShareLink extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: false })
  declare noteId: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false })
  declare createdBy: string;

  @Column({ type: DataType.STRING, allowNull: false, unique: true })
  declare tokenHash: string;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare oneTime: boolean;

  @Column({ type: DataType.DATE, allowNull: true })
  declare expiresAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare usedAt: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare revokedAt: Date | null;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
