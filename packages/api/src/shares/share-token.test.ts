import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateShareToken, hashShareToken, isPlausibleShareToken } from "./share-token";

describe("share tokens", () => {
  it("generates 43-char base64url tokens that pass the shape check", () => {
    const t = generateShareToken();
    assert.equal(t.length, 43);
    assert.ok(isPlausibleShareToken(t));
    assert.notEqual(t, generateShareToken());
  });
  it("hashes deterministically with sha256 hex", () => {
    assert.equal(hashShareToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(hashShareToken("abc"), hashShareToken("abc"));
  });
  it("rejects malformed tokens", () => {
    assert.equal(isPlausibleShareToken("short"), false);
    assert.equal(isPlausibleShareToken("a".repeat(43) + "/"), false);
  });
});
