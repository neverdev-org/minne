import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canJoinImplicitly, deriveThreadTitle, withinReuseWindow } from "./thread-window";

describe("withinReuseWindow", () => {
  const now = new Date("2026-11-01T12:00:00Z");
  it("reuses a thread written to 29 minutes ago", () => {
    assert.equal(withinReuseWindow(new Date("2026-11-01T11:31:00Z"), now), true);
  });
  it("does not reuse a thread older than 30 minutes", () => {
    assert.equal(withinReuseWindow(new Date("2026-11-01T11:29:59Z"), now), false);
  });
  it("accepts the boundary and rejects future timestamps", () => {
    assert.equal(withinReuseWindow(new Date("2026-11-01T11:30:00Z"), now), true);
    assert.equal(withinReuseWindow(new Date("2026-11-01T12:00:01Z"), now), false);
  });
});

describe("canJoinImplicitly", () => {
  const now = new Date("2026-11-01T12:00:00Z");
  const recent = new Date("2026-11-01T11:58:00Z");
  it("joins a recent thread nobody has claimed", () => {
    assert.equal(canJoinImplicitly({ lastWriteAt: recent, claimedAt: null }, now), true);
  });
  it("never joins a thread another conversation addressed explicitly", () => {
    assert.equal(canJoinImplicitly({ lastWriteAt: recent, claimedAt: new Date("2026-11-01T11:50:00Z") }, now), false);
  });
  it("still respects the time window", () => {
    assert.equal(canJoinImplicitly({ lastWriteAt: new Date("2026-11-01T11:00:00Z"), claimedAt: null }, now), false);
  });
});

describe("deriveThreadTitle", () => {
  it("names an unnamed thread after its client and date, never a note title", () => {
    assert.equal(deriveThreadTitle("Claude", new Date("2026-11-10T18:00:00Z")), "Claude · 10 Nov");
    assert.equal(deriveThreadTitle("  ", new Date("2026-01-05T00:00:00Z")), "Client · 5 Jan");
    assert.equal(deriveThreadTitle(null, new Date("2026-12-31T23:59:59Z")), "Client · 31 Dec");
  });
});
