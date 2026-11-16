import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AUTH_STATE_TTL_MS, decodeSignedState, encodeSignedState, resolveReturnTo, safeEqual } from "./oauth-state";

const secret = "test-secret-test-secret";
const origins = { frontendBaseUrl: "https://minne.example", apiOrigin: "https://minne.example" };

describe("signed auth state", () => {
  it("round-trips a payload", () => {
    const token = encodeSignedState({ provider: "github", state: "abc", returnTo: "/x" }, secret, 1000);
    const back = decodeSignedState<{ provider: string; state: string; returnTo: string }>(token, secret, 2000);
    assert.deepEqual(back, { provider: "github", state: "abc", returnTo: "/x", ts: 1000 });
  });
  it("rejects a tampered payload, a wrong secret and garbage", () => {
    const token = encodeSignedState({ state: "abc" }, secret, 1000);
    const [payload, sig] = token.split(".");
    const other = Buffer.from(JSON.stringify({ state: "zzz", ts: 1000 })).toString("base64url");
    assert.equal(decodeSignedState(`${other}.${sig}`, secret, 2000), undefined);
    assert.equal(decodeSignedState(`${payload}.${sig}x`, secret, 2000), undefined);
    assert.equal(decodeSignedState(token, "another-secret-another", 2000), undefined);
    assert.equal(decodeSignedState("nope", secret), undefined);
    assert.equal(decodeSignedState(undefined, secret), undefined);
  });
  it("expires after the TTL", () => {
    const token = encodeSignedState({ state: "abc" }, secret, 1000);
    assert.ok(decodeSignedState(token, secret, 1000 + AUTH_STATE_TTL_MS));
    assert.equal(decodeSignedState(token, secret, 1001 + AUTH_STATE_TTL_MS), undefined);
  });
  it("compares in constant time without throwing on mismatched lengths", () => {
    assert.equal(safeEqual("abc", "abc"), true);
    assert.equal(safeEqual("abc", "abcd"), false);
    assert.equal(safeEqual(undefined, "abc"), false);
  });
});

describe("resolveReturnTo", () => {
  it("accepts same-site paths and own-origin URLs", () => {
    assert.equal(resolveReturnTo("/notes/1?x=1", origins), "https://minne.example/notes/1?x=1");
    assert.equal(
      resolveReturnTo("https://minne.example/authorize?client_id=c", origins),
      "https://minne.example/authorize?client_id=c",
    );
  });
  it("allows the API origin when it differs from the frontend", () => {
    const split = { frontendBaseUrl: "http://localhost:4300/", apiOrigin: "http://localhost:4301" };
    assert.equal(resolveReturnTo("http://localhost:4301/authorize?a=b", split), "http://localhost:4301/authorize?a=b");
    assert.equal(resolveReturnTo("/", split), "http://localhost:4300/");
  });
  it("falls back to the frontend for anything off-site", () => {
    assert.equal(resolveReturnTo("https://evil.example/", origins), "https://minne.example/");
    assert.equal(resolveReturnTo("//evil.example/x", origins), "https://minne.example/");
    assert.equal(resolveReturnTo("/\\evil.example", origins), "https://minne.example/");
    assert.equal(resolveReturnTo("javascript:alert(1)", origins), "https://minne.example/");
    assert.equal(resolveReturnTo(undefined, origins), "https://minne.example/");
  });
});
