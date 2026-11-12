import { Column, DataType, ForeignKey, Model, Table } from "sequelize-typescript";
import { Note } from "../notes/note.model";
import { Thread } from "./thread.model";

export type ThreadAction = "created" | "patched" | "moved" | "read";

/** One row per (thread, note, action); `at` is the latest occurrence. */
@Table({ tableName: "thread_notes", underscored: true, timestamps: false })
export class ThreadNote extends Model {
  @ForeignKey(() => Thread)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare threadId: string;

  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare noteId: string;

  @Column({ type: DataType.STRING, allowNull: false, primaryKey: true })
  declare action: ThreadAction;

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare at: Date;
}
