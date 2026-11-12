import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activityDay, mergeActivity, type ActivityRow } from "./activity-merge";

function row(over: Partial<ActivityRow>): ActivityRow {
  return {
    kind: "patched",
    at: "2026-11-10T09:00:00.000Z",
    noteId: "note-1",
    noteTitle: "Fynd architecture v1",
    spaceId: "space-1",
    spaceName: "Fynd",
    actorKind: "client",
    actorId: "claude",
    actorName: "Claude",
    threadId: null,
    ...over,
  };
}

describe("activityDay", () => {
  it("takes the UTC date part", () => {
    assert.equal(activityDay("2026-11-10T23:59:59.000Z"), "2026-11-10");
  });
});

describe("mergeActivity", () => {
  it("collapses same note + actor + day into one line with a count and the latest time", () => {
    const events = mergeActivity([
      row({ at: "2026-11-10T09:00:00.000Z", threadId: "t1" }),
      row({ at: "2026-11-10T14:30:00.000Z", threadId: "t2" }),
      row({ at: "2026-11-10T16:00:00.000Z", threadId: "t2" }),
    ]);
    assert.equal(events.length, 1);
    assert.equal(events[0].count, 3);
    assert.equal(events[0].at, "2026-11-10T16:00:00.000Z");
    assert.deepEqual(events[0].threadIds, ["t1", "t2"]);
    assert.equal(events[0].id, "patched:note-1:client:claude:2026-11-10");
  });

  it("keeps the latest event's kind (created then patched reads as changed)", () => {
    const events = mergeActivity([
      row({ kind: "patched", at: "2026-11-10T14:00:00.000Z" }),
      row({ kind: "created", at: "2026-11-10T08:00:00.000Z" }),
    ]);
    assert.equal(events.length, 1);
    assert.equal(events[0].kind, "patched");
    assert.equal(events[0].count, 2);
  });

  it("splits by day, actor and note", () => {
    const events = mergeActivity([
      row({ at: "2026-11-10T09:00:00.000Z" }),
      row({ at: "2026-11-11T09:00:00.000Z" }),
      row({ at: "2026-11-10T10:00:00.000Z", actorId: "you", actorKind: "web", actorName: "You" }),
      row({ at: "2026-11-10T11:00:00.000Z", noteId: "note-2" }),
    ]);
    assert.equal(events.length, 4);
    assert.equal(events[0].at, "2026-11-11T09:00:00.000Z");
    const web = events.find((e) => e.actor.kind === "web");
    assert.ok(web && web.actor.kind === "web" && web.actor.userId === "you");
  });

  it("treats actors by name, case-insensitively", () => {
    const events = mergeActivity([
      row({ actorId: "a", actorName: "Claude" }),
      row({ actorId: "b", actorName: "claude" }),
    ]);
    assert.equal(events.length, 1);
    assert.equal(events[0].count, 2);
  });

  it("nulls the note for deleted events", () => {
    const events = mergeActivity([row({ kind: "deleted" })]);
    assert.equal(events[0].note, null);
    assert.equal(events[0].id, "deleted:note-1:client:claude:2026-11-10");
  });

  it("returns newest first and honours the limit", () => {
    const events = mergeActivity(
      [row({ at: "2026-11-09T09:00:00.000Z" }), row({ at: "2026-11-10T09:00:00.000Z" })],
      1
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].day, "2026-11-10");
  });
});
