"use strict";

/**
 * API tokens (sha256 hash only; kind 'pat' or 'oauth') and the OAuth 2.1
 * authorization server tables:
 * oauth_clients (RFC 7591 DCR), oauth_authorization_codes (single-use PKCE codes,
 * hashed) and oauth_authorization_requests (bridge to the SPA consent page).
 */
const uuidPk = (Sequelize) => ({
  type: Sequelize.UUID,
  defaultValue: Sequelize.literal("uuid_generate_v4()"),
  primaryKey: true,
});
const now = (Sequelize) => ({ type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") });

module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "api_tokens",
        {
          id: uuidPk(Sequelize),
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          name: { type: Sequelize.STRING, allowNull: false },
          token_hash: { type: Sequelize.STRING, allowNull: false, unique: true },
          kind: { type: Sequelize.STRING, allowNull: false, defaultValue: "pat" },
          client_id: { type: Sequelize.STRING, allowNull: true },
          client_name: { type: Sequelize.STRING, allowNull: true },
          expires_at: { type: Sequelize.DATE, allowNull: true },
          last_used_at: { type: Sequelize.DATE, allowNull: true },
          revoked_at: { type: Sequelize.DATE, allowNull: true },
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("api_tokens", ["user_id"], { transaction });

      await queryInterface.createTable(
        "oauth_clients",
        {
          id: uuidPk(Sequelize),
          client_id: { type: Sequelize.STRING, allowNull: false, unique: true },
          client_name: { type: Sequelize.STRING, allowNull: true },
          redirect_uris: { type: Sequelize.JSONB, allowNull: false },
          token_endpoint_auth_method: { type: Sequelize.STRING, allowNull: true },
          created_at: now(Sequelize),
        },
        { transaction },
      );

      await queryInterface.createTable(
        "oauth_authorization_codes",
        {
          id: uuidPk(Sequelize),
          code_hash: { type: Sequelize.STRING, allowNull: false, unique: true },
          client_id: { type: Sequelize.STRING, allowNull: false },
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          redirect_uri: { type: Sequelize.STRING, allowNull: false },
          code_challenge: { type: Sequelize.STRING, allowNull: false },
          scopes: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
          expires_at: { type: Sequelize.DATE, allowNull: false },
          used_at: { type: Sequelize.DATE, allowNull: true },
          created_at: now(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("oauth_authorization_codes", ["client_id"], { transaction });
      await queryInterface.addIndex("oauth_authorization_codes", ["user_id"], { transaction });

      await queryInterface.createTable(
        "oauth_authorization_requests",
        {
          id: uuidPk(Sequelize),
          client_id: { type: Sequelize.STRING, allowNull: false },
          redirect_uri: { type: Sequelize.STRING, allowNull: false },
          code_challenge: { type: Sequelize.STRING, allowNull: false },
          state: { type: Sequelize.STRING, allowNull: true },
          scopes: { type: Sequelize.JSONB, allowNull: false, defaultValue: [] },
          user_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          decided_at: { type: Sequelize.DATE, allowNull: true },
          expires_at: { type: Sequelize.DATE, allowNull: false },
          created_at: now(Sequelize),
          updated_at: now(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("oauth_authorization_requests", ["client_id"], { transaction });
      await queryInterface.addIndex("oauth_authorization_requests", ["user_id"], { transaction });
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("oauth_authorization_requests", { transaction });
      await queryInterface.dropTable("oauth_authorization_codes", { transaction });
      await queryInterface.dropTable("oauth_clients", { transaction });
      await queryInterface.dropTable("api_tokens", { transaction });
    }),
};
