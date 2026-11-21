import { BelongsTo, Column, CreatedAt, DataType, ForeignKey, Model, Table, UpdatedAt } from "sequelize-typescript";
import { User } from "../auth/user.model";

@Table({ tableName: "spaces", underscored: true })
export class Space extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false })
  declare ownerId: string;

  @BelongsTo(() => User)
  declare owner: User;

  @Column({ type: DataType.STRING, allowNull: false })
  declare name: string;

  /** Unique per owner. */
  @Column({ type: DataType.STRING, allowNull: false })
  declare slug: string;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare description: string | null;

  /** How notes in this space should be written and kept. Set by the owner from the web app only. */
  @Column({ type: DataType.TEXT, allowNull: true })
  declare writingPreferences: string | null;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
