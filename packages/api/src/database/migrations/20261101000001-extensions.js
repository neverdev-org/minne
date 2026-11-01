"use strict";

/** pgvector for embeddings, uuid-ossp for uuid_generate_v4() defaults. */
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";');
    await queryInterface.sequelize.query("CREATE EXTENSION IF NOT EXISTS vector;");
  },
  down: async () => {
    // Extensions are shared; leave them in place.
  },
};
