import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { configValidationSchema } from "./config.schema";

function validate(env: Record<string, unknown>): Record<string, unknown> {
  const { error, value } = configValidationSchema.validate(
    { DATABASE_URL: "postgresql://x/y", JWT_SECRET: "0123456789abcdef", ...env },
    { allowUnknown: true, abortEarly: false, convert: true },
  );
  if (error) throw error;
  return value as Record<string, unknown>;
}

describe("MIGRATE_ON_START", () => {
  it("defaults to true", () => {
    assert.equal(validate({}).MIGRATE_ON_START, true);
  });
  it("parses string env values", () => {
    assert.equal(validate({ MIGRATE_ON_START: "false" }).MIGRATE_ON_START, false);
    assert.equal(validate({ MIGRATE_ON_START: "true" }).MIGRATE_ON_START, true);
    assert.equal(validate({ MIGRATE_ON_START: "0" }).MIGRATE_ON_START, false);
    assert.equal(validate({ MIGRATE_ON_START: "1" }).MIGRATE_ON_START, true);
  });
  it("rejects a non-boolean", () => {
    assert.throws(() => validate({ MIGRATE_ON_START: "maybe" }));
  });
});
