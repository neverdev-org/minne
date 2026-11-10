import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAllowed, parseAllowedUsers } from "./allowlist";

describe("ALLOWED_USERS", () => {
  it("parses provider:value pairs and ignores junk", () => {
    assert.deepEqual(parseAllowedUsers(" github:octocat, oidc:alice@example.org ,,nope, :x, *"), [
      { provider: "github", value: "octocat" },
      { provider: "oidc", value: "alice@example.org" },
      { provider: "*", value: "*" },
    ]);
    assert.deepEqual(parseAllowedUsers(undefined), []);
    assert.deepEqual(parseAllowedUsers(""), []);
  });
  it("matches any candidate case-insensitively within the provider", () => {
    const entries = parseAllowedUsers("github:OctoCat,oidc:alice@example.org");
    assert.equal(isAllowed(entries, { provider: "github", candidates: ["583231", "octocat", null] }), true);
    assert.equal(isAllowed(entries, { provider: "oidc", candidates: ["sub-1", "alice", "ALICE@example.org"] }), true);
    assert.equal(isAllowed(entries, { provider: "oidc", candidates: ["sub-1", "octocat"] }), false);
    assert.equal(isAllowed(entries, { provider: "github", candidates: [] }), false);
  });
  it("supports wildcards per provider and globally", () => {
    assert.equal(isAllowed(parseAllowedUsers("oidc:*"), { provider: "oidc", candidates: ["anyone"] }), true);
    assert.equal(isAllowed(parseAllowedUsers("oidc:*"), { provider: "github", candidates: ["anyone"] }), false);
    assert.equal(isAllowed(parseAllowedUsers("*"), { provider: "github", candidates: ["anyone"] }), true);
    assert.equal(isAllowed([], { provider: "github", candidates: ["anyone"] }), false);
  });
});
