import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adaptMigration, buildMigrations, listMigrationNames, type MigrationContext } from "./migrate";

const ctx = { queryInterface: { id: "qi" }, Sequelize: { id: "seq" } } as unknown as MigrationContext;

describe("migration list adapter", () => {
  it("lists only .js files in file-name order", () => {
    const dir = mkdtempSync(join(tmpdir(), "minne-migrations-"));
    for (const f of ["20261102-b.js", "20261101-a.js", "notes.md", "20261103-c.ts"]) writeFileSync(join(dir, f), "");
    assert.deepEqual(listMigrationNames(dir), ["20261101-a.js", "20261102-b.js"]);
  });

  it("builds runnables in order and calls up/down with (queryInterface, Sequelize)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "minne-migrations-"));
    writeFileSync(join(dir, "20261101-a.js"), "module.exports = {};");
    writeFileSync(join(dir, "20261102-b.js"), "module.exports = {};");
    const calls: string[] = [];
    const load = (path: string) => {
      const name = path.split("/").pop() as string;
      return {
        up: (qi: unknown, seq: unknown) => {
          calls.push(`${name}:up:${(qi as { id: string }).id}:${(seq as { id: string }).id}`);
        },
        down: (qi: unknown) => {
          calls.push(`${name}:down:${(qi as { id: string }).id}`);
        },
      };
    };

    const migrations = buildMigrations(dir, ctx, load);
    assert.deepEqual(
      migrations.map((m) => m.name),
      ["20261101-a.js", "20261102-b.js"],
    );

    await migrations[0].up({ name: migrations[0].name, path: migrations[0].path, context: ctx });
    await migrations[1].down?.({ name: migrations[1].name, path: migrations[1].path, context: ctx });
    assert.deepEqual(calls, ["20261101-a.js:up:qi:seq", "20261102-b.js:down:qi"]);
  });

  it("adapts a module and tolerates a missing down", async () => {
    const seen: unknown[] = [];
    const adapted = adaptMigration("x.js", "/x.js", { up: (qi, seq) => void seen.push(qi, seq) }, ctx);
    await adapted.up({ name: "x.js", path: "/x.js", context: ctx });
    assert.deepEqual(seen, [ctx.queryInterface, ctx.Sequelize]);

    const noDown = adaptMigration("y.js", "/y.js", {}, ctx);
    await noDown.down?.({ name: "y.js", path: "/y.js", context: ctx });
  });
});
