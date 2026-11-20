import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ONBOARDING_PROVENANCE, OnboardingService } from "./onboarding.service";
import { findTemplatesDir } from "./templates";

function setup(failOn?: string) {
  const writes: { spaceId: string; userId: string; title: string; parentId: string | null; provenance: string }[] = [];
  const notesService = {
    createSystemNote: async (
      spaceId: string,
      userId: string,
      input: { markdown: string; parentId?: string | null },
      provenance: string,
    ) => {
      const title = input.markdown.match(/^# (.+)$/m)?.[1] ?? "";
      if (title === failOn) throw new Error("boom");
      writes.push({ spaceId, userId, title, parentId: input.parentId ?? null, provenance });
      return { id: `n${writes.length}` };
    },
  };
  const spacesService = { defaultSpace: async () => ({ id: "s1" }) };
  return { service: new OnboardingService(notesService as never, spacesService as never), writes };
}

describe("onboarding notes", () => {
  it("finds the templates from the source tree", () => {
    assert.ok(findTemplatesDir(), "templates/onboarding not found walking up from src/onboarding");
  });

  it("creates Start here and the example project with its three children in the default space", async () => {
    const { service, writes } = setup();
    assert.equal(await service.seed("u1"), 5);
    assert.deepEqual(
      writes.map((w) => [w.title, w.parentId]),
      [
        ["Start here", null],
        ["Example project", null],
        ["Overview", "n2"],
        ["Decisions", "n2"],
        ["Parked", "n2"],
      ],
    );
    assert.ok(writes.every((w) => w.spaceId === "s1" && w.userId === "u1" && w.provenance === ONBOARDING_PROVENANCE));
  });

  it("never throws: a missing template dir or a failed write skips onboarding", async () => {
    assert.equal(await setup().service.seed("u1", null), 0);
    assert.equal(await setup("Overview").service.seed("u1"), 0);
  });
});
