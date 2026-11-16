// sequelize-cli config. Reads the repo-root .env so `npm run db:migrate` works from anywhere,
// and honours DATABASE_URL_FILE (Docker/Swarm secrets) like the API's own config loader does.
const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../../../.env") });

let url = process.env.DATABASE_URL;
if (process.env.DATABASE_URL_FILE) {
  url = fs.readFileSync(process.env.DATABASE_URL_FILE, "utf8").trim();
}
if (!url) {
  throw new Error("DATABASE_URL (or DATABASE_URL_FILE) is not set (copy .env.example to .env at the repo root)");
}

const common = { url, dialect: "postgres", logging: false };
module.exports = { development: common, test: common, production: common };
