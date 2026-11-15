"use strict";

/**
 * External logins become their own table so one user can sign in with several
 * providers. `users.auth_provider` / `provider_id` stay as "created via", and any
 * existing non-dev user is copied over so they keep signing in.
 */
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "user_identities",
        {
          id: { type: Sequelize.UUID, defaultValue: Sequelize.literal("uuid_generate_v4()"), primaryKey: true },
          user_id: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "users", key: "id" },
            onDelete: "CASCADE",
          },
          provider: { type: Sequelize.STRING, allowNull: false },
          issuer: { type: Sequelize.STRING, allowNull: false },
          provider_id: { type: Sequelize.STRING, allowNull: false },
          login: { type: Sequelize.STRING, allowNull: true },
          email: { type: Sequelize.STRING, allowNull: true },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
          updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("NOW()") },
        },
        { transaction },
      );
      await queryInterface.addIndex("user_identities", ["provider", "issuer", "provider_id"], {
        unique: true,
        transaction,
      });
      await queryInterface.addIndex("user_identities", ["user_id"], { transaction });

      await queryInterface.sequelize.query(
        `
        INSERT INTO user_identities (user_id, provider, issuer, provider_id, login)
        SELECT id, auth_provider, 'github.com', provider_id, username
        FROM users
        WHERE auth_provider = 'github' AND provider_id IS NOT NULL
      `,
        { transaction },
      );
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("user_identities", { transaction });
    }),
};
