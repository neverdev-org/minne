import { Column, CreatedAt, DataType, ForeignKey, Model, Table, UpdatedAt } from "sequelize-typescript";
import { Note } from "./note.model";

/**
 * Search chunk. The `tsv` tsvector is a generated column in Postgres and is
 * deliberately not declared here so Sequelize never tries to write it.
 */
@Table({ tableName: "chunks", underscored: true })
export class Chunk extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Note)
  @Column({ type: DataType.UUID, allowNull: false })
  declare noteId: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare blockId: string | null;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare ord: number;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare text: string;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
