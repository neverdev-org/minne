import { Column, CreatedAt, DataType, ForeignKey, Model, Table, UpdatedAt } from "sequelize-typescript";
import { User } from "../auth/user.model";
import { Space } from "./space.model";

export type SpaceRole = "owner" | "editor" | "viewer";

/** Membership rows; the owner row is created together with the space. */
@Table({ tableName: "space_members", underscored: true })
export class SpaceMember extends Model {
  @ForeignKey(() => Space)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare spaceId: string;

  @ForeignKey(() => User)
  @Column({ type: DataType.UUID, allowNull: false, primaryKey: true })
  declare userId: string;

  @Column({ type: DataType.STRING, allowNull: false, defaultValue: "editor" })
  declare role: SpaceRole;

  @CreatedAt
  declare createdAt: Date;

  @UpdatedAt
  declare updatedAt: Date;
}
