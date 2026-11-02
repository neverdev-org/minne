import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAllowed, parseAllowedUsers } from "./allowlist";

describe("ALLOWED_USERS", () => {
  it("parses provider:value pairs and ignores junk", () => {
    assert.deepEqual(parseAllowedUsers(" github:joenas, oidc:jon@example.org ,,nope, :x, *"), [
      { provider: "github", value: "joenas" },
      { provider: "oidc", value: "jon@example.org" },
      { provider: "*", value: "*" },
    ]);
    assert.deepEqual(parseAllowedUsers(undefined), []);
    assert.deepEqual(parseAllowedUsers(""), []);
  });
  it("matches any candidate case-insensitively within the provider", () => {
    const entries = parseAllowedUsers("github:JoeNas,oidc:jon@example.org");
    assert.equal(isAllowed(entries, { provider: "github", candidates: ["1104793", "joenas", null] }), true);
    assert.equal(isAllowed(entries, { provider: "oidc", candidates: ["sub-1", "jon", "JON@example.org"] }), true);
    assert.equal(isAllowed(entries, { provider: "oidc", candidates: ["sub-1", "joenas"] }), false);
    assert.equal(isAllowed(entries, { provider: "github", candidates: [] }), false);
  });
  it("supports wildcards per provider and globally", () => {
    assert.equal(isAllowed(parseAllowedUsers("oidc:*"), { provider: "oidc", candidates: ["anyone"] }), true);
    assert.equal(isAllowed(parseAllowedUsers("oidc:*"), { provider: "github", candidates: ["anyone"] }), false);
    assert.equal(isAllowed(parseAllowedUsers("*"), { provider: "github", candidates: ["anyone"] }), true);
    assert.equal(isAllowed([], { provider: "github", candidates: ["anyone"] }), false);
  });
});
