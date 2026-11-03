"use strict";

/** pgvector for embeddings, uuid-ossp for uuid_generate_v4() defaults. */
module.exports = {
  up: (queryInterface) =>
    queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";', { transaction });
      await queryInterface.sequelize.query("CREATE EXTENSION IF NOT EXISTS vector;", { transaction });
    }),
  down: async () => {
    // Extensions are shared; leave them in place.
  },
};
