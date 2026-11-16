import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  checkInvite,
  generateInviteToken,
  hashInviteToken,
  inviteStatus,
  isPlausibleInviteToken,
  RateLimiter,
  type InviteState,
} from "./invite-rules";

const now = new Date("2026-11-03T12:00:00Z");
const active = (over: Partial<InviteState> = {}): InviteState => ({
  revokedAt: null,
  expiresAt: new Date(now.getTime() + 86_400_000),
  uses: 0,
  maxUses: 1,
  email: null,
  ...over,
});

describe("invite tokens", () => {
  it("are 256-bit base64url strings that pass the shape check", () => {
    const t = generateInviteToken();
    assert.equal(t.length, 43);
    assert.equal(Buffer.from(t, "base64url").length, 32);
    assert.ok(isPlausibleInviteToken(t));
    assert.notEqual(t, generateInviteToken());
  });
  it("are stored as a sha256 hex hash, never the plaintext", () => {
    const t = generateInviteToken();
    assert.match(hashInviteToken(t), /^[0-9a-f]{64}$/);
    assert.notEqual(hashInviteToken(t), t);
    assert.equal(hashInviteToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("rejects malformed tokens before any lookup", () => {
    assert.equal(isPlausibleInviteToken("short"), false);
    assert.equal(isPlausibleInviteToken(`${"a".repeat(42)}/`), false);
    assert.equal(isPlausibleInviteToken(undefined), false);
  });
});

describe("invite status", () => {
  it("is active within its window and below max uses", () => {
    assert.equal(inviteStatus(active(), now), "active");
    assert.equal(checkInvite(active(), { email: null }, now), null);
  });
  it("expires at expires_at", () => {
    const expired = active({ expiresAt: new Date(now.getTime() - 1) });
    assert.equal(inviteStatus(expired, now), "expired");
    assert.equal(checkInvite(expired, { email: null }, now), "expired");
    assert.equal(inviteStatus(active({ expiresAt: now }), now), "expired");
  });
  it("is used up at max uses (single use by default)", () => {
    assert.equal(checkInvite(active({ uses: 1 }), { email: null }, now), "used");
    assert.equal(checkInvite(active({ uses: 1, maxUses: 3 }), { email: null }, now), null);
    assert.equal(checkInvite(active({ uses: 3, maxUses: 3 }), { email: null }, now), "used");
  });
  it("stays revoked even when also used or expired", () => {
    const revoked = active({ revokedAt: now, uses: 1, expiresAt: new Date(0) });
    assert.equal(inviteStatus(revoked, now), "revoked");
    assert.equal(checkInvite(revoked, { email: "a@b.c" }, now), "revoked");
  });
  it("locks to an email, case-insensitively, and refuses logins without one", () => {
    const locked = active({ email: "anna@example.org" });
    assert.equal(checkInvite(locked, { email: "Anna@Example.org" }, now), null);
    assert.equal(checkInvite(locked, { email: "jon@example.org" }, now), "email_mismatch");
    assert.equal(checkInvite(locked, { email: null }, now), "email_mismatch");
  });
});

describe("RateLimiter", () => {
  it("allows up to the limit per window and per key", () => {
    const rl = new RateLimiter(2, 1000);
    assert.equal(rl.take("a", 0), true);
    assert.equal(rl.take("a", 10), true);
    assert.equal(rl.take("a", 20), false);
    assert.equal(rl.take("b", 20), true);
    assert.equal(rl.take("a", 1000), true);
  });
});
