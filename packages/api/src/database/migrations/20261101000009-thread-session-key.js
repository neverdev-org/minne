"use strict";

/**
 * `session_key`: hash of the MCP session the thread was started from. Writes
 * without an explicit thread only join a thread from the same session, so
 * several concurrent conversations on one client never merge.
 */
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "threads",
        "session_key",
        { type: Sequelize.STRING(64), allowNull: true },
        { transaction },
      );
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("threads", "session_key", { transaction });
    }),
};
