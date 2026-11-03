import { Column, CreatedAt, DataType, ForeignKey, Model, Table, UpdatedAt } from "sequelize-typescript";
import { Space } from "../spaces/space.model";
import { User } from "../auth/user.model";

/** One conversation's worth of writes from one client. */
@Table({ tableName: "threads", underscored: true })
export class Thread extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Space)
  @Column({ type: DataType.UUID, allowNull: false })
  declare spaceId: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false })
  declare userId: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare clientId: string;

  @Column({ type: DataType.STRING, allowNull: false })
  declare clientName: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare title: string | null;

  @Column({ type: DataType.TEXT, allowNull: true })
  declare summary: string | null;

  @Column({ type: DataType.JSONB, allowNull: true })
  declare decisions: unknown[] | null;

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare startedAt: Date;

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare lastWriteAt: Date;

  /** MCP session the thread started in (hashed); implicit writes only join within a session. */
  @Column({ type: DataType.STRING(64), allowNull: true })
  declare sessionKey: string | null;

  /** First time a caller addressed this thread explicitly; see thread-window.ts. */
  @Column({ type: DataType.DATE, allowNull: true })
  declare claimedAt: Date | null;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
