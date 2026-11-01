import { Column, CreatedAt, DataType, ForeignKey, Model, Table } from "sequelize-typescript";
import { Note } from "./note.model";

/**
 * One row per (merged) edit: `diff` is a unified diff from `baseVersion` to
 * `version`. Consecutive edits from the same thread within 10 minutes collapse
 * into one row (see NotesService.recordVersion).
 */
@Table({ tableName: "note_versions", underscored: true, updatedAt: false })
export class NoteVersion extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: false })
  declare noteId: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare version: number;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare baseVersion: number;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare diff: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare clientId: string;

  @Column({ type: DataType.UUID, allowNull: true })
  declare threadId: string | null;

  @Column({ type: DataType.UUID, allowNull: true })
  declare userId: string | null;

  @CreatedAt
  declare createdAt: Date;
}
