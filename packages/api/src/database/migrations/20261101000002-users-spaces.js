"use strict";

const uuidPk = (Sequelize) => ({
  type: Sequelize.UUID,
  defaultValue: Sequelize.literal("uuid_generate_v4()"),
  primaryKey: true,
});
const timestamps = (Sequelize) => ({
  created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
  updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
});

module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "users",
        {
          id: uuidPk(Sequelize),
          username: { type: Sequelize.STRING, allowNull: false, unique: true },
          display_name: { type: Sequelize.STRING, allowNull: true },
          avatar_url: { type: Sequelize.STRING, allowNull: true },
          auth_provider: { type: Sequelize.STRING, allowNull: false, defaultValue: "dev" },
          provider_id: { type: Sequelize.STRING, allowNull: true },
          is_admin: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          ...timestamps(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("users", ["auth_provider", "provider_id"], { unique: true, transaction });

      await queryInterface.createTable(
        "spaces",
        {
          id: uuidPk(Sequelize),
          owner_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          name: { type: Sequelize.STRING, allowNull: false },
          slug: { type: Sequelize.STRING, allowNull: false },
          description: { type: Sequelize.TEXT, allowNull: true },
          ...timestamps(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("spaces", ["owner_id", "slug"], { unique: true, transaction });

      await queryInterface.createTable(
        "space_members",
        {
          space_id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
            references: { model: "spaces", key: "id" },
            onDelete: "CASCADE",
          },
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          role: { type: Sequelize.STRING, allowNull: false, defaultValue: "editor" },
          ...timestamps(Sequelize),
        },
        { transaction },
      );
      await queryInterface.addIndex("space_members", ["user_id"], { transaction });
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("space_members", { transaction });
      await queryInterface.dropTable("spaces", { transaction });
      await queryInterface.dropTable("users", { transaction });
    }),
};
