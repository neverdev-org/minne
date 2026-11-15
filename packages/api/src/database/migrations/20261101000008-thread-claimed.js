"use strict";

/**
 * `claimed_at`: set the first time a client passes `thread=<id>` explicitly. Writes
 * without a thread may only join an unclaimed recent thread, so a conversation that
 * is carrying its id never gets another conversation's writes mixed in.
 */
module.exports = {
  up: (queryInterface, Sequelize) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "threads",
        "claimed_at",
        { type: Sequelize.DATE, allowNull: true },
        { transaction },
      );
    }),

  down: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("threads", "claimed_at", { transaction });
    }),
};
