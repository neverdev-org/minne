"use strict";

/** Public share links: only the sha256 of the URL token is stored. */
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "share_links",
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal("uuid_generate_v4()"), primaryKey: true },
          note_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "notes", key: "id" },
            onDelete: "CASCADE",
          },
          created_by: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          token_hash: { type: Sequelize.STRING, allowNull: false, unique: true },
          one_time: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          expires_at: { type: Sequelize.DATE, allowNull: true },
          used_at: { type: Sequelize.DATE, allowNull: true },
          revoked_at: { type: Sequelize.DATE, allowNull: true },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
          updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("share_links", ["note_id"], { transaction });
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("share_links", { transaction });
    }),
};
