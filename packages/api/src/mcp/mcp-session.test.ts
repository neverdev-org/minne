import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashSessionId, sessionKeyFor } from "./mcp-session";

function res() {
  const headers: Record<string, string> = {};
  return {
    headers,
    setHeader: (k: string, v: string | number | readonly string[]) => {
      headers[k] = String(v);
    },
  };
}

describe("MCP session key", () => {
  it("issues a session id on initialize and returns its hash", () => {
    const r = res();
    const key = sessionKeyFor({ headers: {}, body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} } }, r);
    assert.match(r.headers["mcp-session-id"], /^[0-9a-f-]{36}$/);
    assert.equal(key, hashSessionId(r.headers["mcp-session-id"]));
    assert.notEqual(key, r.headers["mcp-session-id"], "the raw id is never the key");
  });
  it("hashes the echoed header on later requests and sets nothing", () => {
    const r = res();
    const key = sessionKeyFor({ headers: { "mcp-session-id": "abc" }, body: { method: "tools/call" } }, r);
    assert.equal(key, hashSessionId("abc"));
    assert.deepEqual(r.headers, {});
  });
  it("returns null without a header, and handles batches", () => {
    assert.equal(sessionKeyFor({ headers: {}, body: { method: "tools/call" } }, res()), null);
    const r = res();
    assert.ok(sessionKeyFor({ headers: {}, body: [{ method: "ping" }, { method: "initialize" }] }, r));
    assert.ok(r.headers["mcp-session-id"]);
  });
});
