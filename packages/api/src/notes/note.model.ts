import { BelongsTo, Column, CreatedAt, DataType, ForeignKey, Model, Table, UpdatedAt } from "sequelize-typescript";
import { Space } from "../spaces/space.model";
import { User } from "../auth/user.model";
import type { Block, OutlineItem } from "./core";

@Table({ tableName: "notes", underscored: true })
export class Note extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Space)
  @Column({ type: DataType.UUID, allowNull: false })
  declare spaceId: string;

  /** Nested pages: parent note in the same space, null at the top level. */
  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: true })
  declare parentId: string | null;

  @BelongsTo(() => Note, { foreignKey: "parentId", constraints: false })
  declare parent: Note | null;

  /** Order among siblings (0-based, renumbered on move). */
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare position: number;

  @Column({ type: DataType.STRING, allowNull: false, defaultValue: "Untitled" })
  declare title: string;

  @Column({ type: DataType.TEXT, allowNull: false, defaultValue: "" })
  declare markdown: string;

  @Column({ type: DataType.JSONB, allowNull: false, defaultValue: [] })
  declare blocks: Block[];

  @Column({ type: DataType.JSONB, allowNull: false, defaultValue: [] })
  declare outline: OutlineItem[];

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 1 })
  declare version: number;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: true })
  declare createdBy: string | null;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: true })
  declare updatedBy: string | null;

  /** Provenance: OAuth client id, `pat:<id>`, or `web`. */
  @Column({ type: DataType.STRING, allowNull: false, defaultValue: "web" })
  declare updatedByClient: string;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
