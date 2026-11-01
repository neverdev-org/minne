// sequelize-cli config. Reads the repo-root .env so `npm run db:migrate` works from anywhere.
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../../../.env") });

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set (copy .env.example to .env at the repo root)");
}

const common = { url, dialect: "postgres", logging: false };
module.exports = { development: common, test: common, production: common };
