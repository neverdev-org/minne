import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveFileSecrets } from "./file-secrets";

describe("*_FILE secrets", () => {
  it("resolves files into a copy, trimmed, with the file winning, and leaves the env alone", () => {
    const dir = mkdtempSync(join(tmpdir(), "minne-secrets-"));
    writeFileSync(join(dir, "db"), "postgresql://u:p@db/minne\n");
    writeFileSync(join(dir, "jwt"), "  s3cret  ");
    const env: NodeJS.ProcessEnv = {
      DATABASE_URL_FILE: join(dir, "db"),
      JWT_SECRET_FILE: join(dir, "jwt"),
      JWT_SECRET: "plain-should-lose",
      OTHER: "x",
    };
    const resolved = resolveFileSecrets(env);
    assert.equal(resolved.DATABASE_URL, "postgresql://u:p@db/minne");
    assert.equal(resolved.JWT_SECRET, "s3cret");
    assert.equal(resolved.OTHER, "x");
    assert.equal("DATABASE_URL_FILE" in resolved, false);
    assert.equal(env.DATABASE_URL, undefined, "secret must not be written back into the environment");
    assert.equal(env.JWT_SECRET, "plain-should-lose");
  });
  it("fails loudly on a missing file", () => {
    assert.throws(() => resolveFileSecrets({ JWT_SECRET_FILE: "/nonexistent/secret" }), /Failed to read secret file/);
  });
});
