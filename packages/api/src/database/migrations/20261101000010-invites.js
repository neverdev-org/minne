"use strict";

/**
 * Invites: a link that lets someone create an account without being on
 * ALLOWED_USERS. Only the sha256 of the token is stored. `space_id` / `role` are
 * reserved for inviting straight into a shared space (not used yet).
 * `users.disabled_at`: an admin can disable an account.
 */
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "invites",
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal("uuid_generate_v4()"), primaryKey: true },
          token_hash: { type: Sequelize.STRING(64), allowNull: false, unique: true },
          created_by: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          note: { type: Sequelize.STRING, allowNull: true },
          email: { type: Sequelize.STRING, allowNull: true },
          expires_at: { type: Sequelize.DATE, allowNull: false },
          max_uses: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
          uses: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
          revoked_at: { type: Sequelize.DATE, allowNull: true },
          space_id: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: "spaces", key: "id" },
            onDelete: "SET NULL",
          },
          role: { type: Sequelize.STRING, allowNull: true },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
          updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("invites", ["created_by"], { transaction });

      await queryInterface.createTable(
        "invite_uses",
        {
          invite_id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
            references: { model: "invites", key: "id" },
            onDelete: "CASCADE",
          },
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          used_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("invite_uses", ["user_id"], { transaction });

      await queryInterface.addColumn(
        "users",
        "disabled_at",
        { type: Sequelize.DATE, allowNull: true },
        { transaction },
      );
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("users", "disabled_at", { transaction });
      await queryInterface.dropTable("invite_uses", { transaction });
      await queryInterface.dropTable("invites", { transaction });
    }),
};
