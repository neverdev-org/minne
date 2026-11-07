import { Column, CreatedAt, DataType, ForeignKey, Model, Table } from "sequelize-typescript";
import { Note } from "./note.model";

/**
 * One `[[wikilink]]` occurrence in a note, keyed by the block it lives in and the text inside
 * the brackets. `toNoteId` is null while unresolved (`reason` says why); `toBlock` carries the
 * resolved `#anchor`. The table is rebuilt from Markdown on every write of the source note.
 */
@Table({ tableName: "note_links", underscored: true, updatedAt: false })
export class NoteLink extends Model {
  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare fromNoteId: string;

  /** Block id of the component holding the link; "" for top-level prose. */
  @Column({ type: DataType.STRING, allowNull: false, primaryKey: true, defaultValue: "" })
  declare fromBlock: string;

  /** Inner text of `[[…]]` as written (`Target#h2|label`), trimmed. */
  @Column({ type: DataType.STRING, allowNull: false, primaryKey: true })
  declare rawTarget: string;

  /** Display override from `[[Target|label]]`. */
  @Column({ type: DataType.STRING, allowNull: true })
  declare label: string | null;

  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: true })
  declare toNoteId: string | null;

  /** Block the `#anchor` resolved to in the target note (heading or component id). */
  @Column({ type: DataType.STRING, allowNull: true })
  declare toBlock: string | null;

  /** Why the link is unresolved: `not_found` or `ambiguous`; null when resolved. */
  @Column({ type: DataType.STRING, allowNull: true })
  declare reason: string | null;

  @CreatedAt
  declare createdAt: Date;
}
