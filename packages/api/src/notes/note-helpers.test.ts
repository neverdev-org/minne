import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ensureTitle, normalizeWikilink, shouldMergeVersions, snippetFromMarkdown } from "./note-helpers";

describe("shouldMergeVersions", () => {
  const now = new Date("2026-11-01T12:00:00Z");
  it("merges same-thread edits within 10 minutes", () => {
    assert.equal(
      shouldMergeVersions({ threadId: "t1", createdAt: new Date("2026-11-01T11:55:00Z") }, { threadId: "t1", now }),
      true
    );
  });
  it("does not merge across threads, without threads, or after the window", () => {
    assert.equal(
      shouldMergeVersions({ threadId: "t1", createdAt: new Date("2026-11-01T11:55:00Z") }, { threadId: "t2", now }),
      false
    );
    assert.equal(
      shouldMergeVersions({ threadId: null, createdAt: new Date("2026-11-01T11:55:00Z") }, { threadId: null, now }),
      false
    );
    assert.equal(
      shouldMergeVersions({ threadId: "t1", createdAt: new Date("2026-11-01T11:49:00Z") }, { threadId: "t1", now }),
      false
    );
  });
});

describe("snippetFromMarkdown", () => {
  it("skips the title and fences and strips inline markup", () => {
    const md = "# Title\n\nSome **bold** prose with a [[Link|alias]] and [x](http://e).\n\n```callout id=c1\nhidden\n```\n\nMore.";
    assert.equal(snippetFromMarkdown(md), "Some bold prose with a Link and x. More.");
  });
  it("truncates with an ellipsis", () => {
    assert.equal(snippetFromMarkdown("a".repeat(300), 20).length, 20);
  });
});

describe("normalizeWikilink / ensureTitle", () => {
  it("drops alias and heading fragments", () => {
    assert.equal(normalizeWikilink("Auth#Flow|see auth"), "Auth");
  });
  it("prepends an H1 only when missing", () => {
    assert.equal(ensureTitle("body", "T", false), "# T\n\nbody");
    assert.equal(ensureTitle("# Own\nbody", "T", true), "# Own\nbody");
  });
});
