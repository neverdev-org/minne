import { Column, CreatedAt, DataType, Model, Table } from "sequelize-typescript";

/**
 * An OAuth client registered through RFC 7591 dynamic client registration.
 * Registration is open by design: the MCP spec expects DCR.
 */
@Table({ tableName: "oauth_clients", underscored: true, updatedAt: false })
export class OAuthClient extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @Column({ type: DataType.STRING, allowNull: false, unique: true })
  declare clientId: string;

  @Column({ type: DataType.STRING, allowNull: true })
  declare clientName: string | null;

  @Column({ type: DataType.JSONB, allowNull: false })
  declare redirectUris: string[];

  @Column({ type: DataType.STRING, allowNull: true })
  declare tokenEndpointAuthMethod: string | null;

  @CreatedAt
  declare createdAt: Date;
}
