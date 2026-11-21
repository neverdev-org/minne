/**
 * Writing preferences: how the user wants notes written and kept, once globally (users) and
 * once per space (spaces, set by the owner). Appended to the MCP server instructions at
 * `initialize`; editable only from the web app (cookie session), never over MCP.
 */
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "users",
        "writing_preferences",
        { type: Sequelize.TEXT, allowNull: true },
        { transaction },
      );
      await queryInterface.addColumn(
        "spaces",
        "writing_preferences",
        { type: Sequelize.TEXT, allowNull: true },
        { transaction },
      );
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("spaces", "writing_preferences", { transaction });
      await queryInterface.removeColumn("users", "writing_preferences", { transaction });
    }),
};
