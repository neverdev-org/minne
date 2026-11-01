import { Column, CreatedAt, DataType, ForeignKey, Model, Table } from "sequelize-typescript";
import { Note } from "./note.model";

/** A `[[wikilink]]` from one note to a title; `toNoteId` is null while unresolved. */
@Table({ tableName: "note_links", underscored: true, updatedAt: false })
export class NoteLink extends Model {
  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare fromNoteId: string;

  @Column({ type: DataType.STRING, allowNull: false, primaryKey: true })
  declare targetTitle: string;

  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: true })
  declare toNoteId: string | null;

  @CreatedAt
  declare createdAt: Date;
}
