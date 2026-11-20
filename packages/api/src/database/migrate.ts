import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Logger } from "@nestjs/common";
import { Sequelize } from "sequelize";
import { SequelizeStorage, Umzug, type RunnableMigration } from "umzug";

/**
 * Migrations are plain CommonJS files exporting `up(queryInterface, Sequelize)` / `down(...)`,
 * the same contract `sequelize-cli` applies. Umzug reads them and drives the shared
 * `SequelizeMeta` ledger, so `npm run db:migrate` and this runner agree on what has run.
 */
export type MigrationContext = {
  queryInterface: ReturnType<Sequelize["getQueryInterface"]>;
  Sequelize: typeof Sequelize;
};

type MigrationModule = {
  up?: (queryInterface: MigrationContext["queryInterface"], sequelize: typeof Sequelize) => unknown;
  down?: (queryInterface: MigrationContext["queryInterface"], sequelize: typeof Sequelize) => unknown;
};

/** Session-level advisory-lock key: any fixed bigint; arbitrary but stable across replicas. */
export const MIGRATION_LOCK_KEY = 774_213_001;

/** Migration files, picked up in file-name order — the same order `sequelize-cli` applies them. */
export function listMigrationNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .sort();
}

/** Adapt one `up(queryInterface, Sequelize)` module to Umzug's `{ up, down }` runnable shape. */
export function adaptMigration(
  name: string,
  path: string,
  mod: MigrationModule,
  context: MigrationContext,
): RunnableMigration<MigrationContext> {
  return {
    name,
    path,
    up: async () => {
      await mod.up?.(context.queryInterface, context.Sequelize);
    },
    down: async () => {
      await mod.down?.(context.queryInterface, context.Sequelize);
    },
  };
}

/** Resolve and adapt every migration file in `dir` into runnable migrations. */
export function buildMigrations(
  dir: string,
  context: MigrationContext,
  load: (path: string) => MigrationModule = require,
): RunnableMigration<MigrationContext>[] {
  return listMigrationNames(dir).map((name) => {
    const path = join(dir, name);
    return adaptMigration(name, path, load(path), context);
  });
}

/**
 * Migrations ship as `.js` next to `src/database`, but the file that runs them lives in
 * `dist/database` once compiled, so resolve both layouts. Falls back to the source path.
 */
export function migrationsDir(): string {
  const candidates = [
    join(__dirname, "migrations"), // tsx / dev: src/database
    join(__dirname, "..", "..", "src", "database", "migrations"), // compiled: dist/database → src/database
  ];
  return candidates.find((c) => existsSync(c)) ?? candidates[candidates.length - 1];
}

/**
 * Apply pending migrations with a Postgres advisory lock held for the whole run on a
 * dedicated connection, so two replicas booting at once never run the same migration twice.
 * Logs each migration through Nest's `Logger`; a no-op when the schema is already current.
 * Throws on failure — the caller decides how to exit.
 */
export async function runMigrations(sequelize: Sequelize, logger: Logger, dir = migrationsDir()): Promise<void> {
  const context: MigrationContext = { queryInterface: sequelize.getQueryInterface(), Sequelize };
  const umzug = new Umzug({
    migrations: buildMigrations(dir, context),
    // Shared ledger with sequelize-cli: same table, same `name` column, no timestamps.
    storage: new SequelizeStorage({ sequelize, modelName: "SequelizeMeta", tableName: "SequelizeMeta" }),
    logger: undefined,
  });
  umzug.on("migrated", ({ name }) => logger.log(`applied migration ${name}`));

  const connection = (await sequelize.connectionManager.getConnection({
    type: "write",
  })) as unknown as { query(sql: string): Promise<unknown> };
  try {
    // Held on this one connection until every migration is applied and logged.
    await connection.query(`SELECT pg_advisory_lock(${MIGRATION_LOCK_KEY})`);
    const pending = await umzug.pending();
    if (pending.length === 0) {
      logger.log("database schema up to date");
      return;
    }
    logger.log(`applying ${pending.length} pending migration(s)`);
    await umzug.up();
  } finally {
    try {
      await connection.query(`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`);
    } catch (error) {
      logger.warn(`failed to release migration lock: ${String(error)}`);
    }
    sequelize.connectionManager.releaseConnection(connection);
  }
}
