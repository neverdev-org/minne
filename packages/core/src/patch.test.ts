import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPatch, assignIds, parseNote, PatchError } from "./index.js";

const BASE = assignIds(`# Title

Intro paragraph.

## One

First body.

\`\`\`checklist
- [ ] a
- [x] b
\`\`\`

### Sub

Sub body.

## Two

Second body with word.

\`\`\`callout tone=tip
word
\`\`\`
`).markdown;

const expectError = (ops: Parameters<typeof applyPatch>[1], code: string, re: RegExp) => {
  assert.throws(
    () => applyPatch(BASE, ops),
    (err: unknown) => err instanceof PatchError && err.code === code && re.test(err.message),
    `expected ${code} matching ${re}`,
  );
};

test("ids in the fixture are as expected", () => {
  const p = parseNote(BASE);
  assert.deepEqual(
    p.outline.map((o) => o.id),
    ["h1", "h2", "h3", "h4"],
  );
  assert.deepEqual(p.outline[1]!.blockIds, ["k1"]);
  assert.deepEqual(p.outline[3]!.blockIds, ["c1"]);
});

test("append adds blocks at the end and assigns ids", () => {
  const r = applyPatch(BASE, [{ op: "append", markdown: "```callout\nnew\n```" }]);
  assert.ok(r.markdown.endsWith("word\n```\n\n```callout id=c2\nnew\n```\n"));
  assert.deepEqual(r.assigned, [{ id: "c2", kind: "component", name: "callout" }]);
  const empty = applyPatch("", [{ op: "append", markdown: "Hello" }]);
  assert.equal(empty.markdown, "Hello\n");
});

test("replace_block on a component and a heading", () => {
  const r = applyPatch(BASE, [
    { op: "replace_block", block_id: "c1", markdown: "```callout id=c1 tone=danger\nchanged\n```" },
  ]);
  assert.ok(r.markdown.includes("Second body with word.\n\n```callout id=c1 tone=danger\nchanged\n```\n"));
  assert.ok(!r.markdown.includes("tone=tip"));
  const h = applyPatch(BASE, [{ op: "replace_block", block_id: "h3", markdown: "### Renamed" }]);
  assert.ok(h.markdown.includes("### Renamed {#h3}\n\nSub body."));
});

test("insert_after / insert_before keep one blank line around", () => {
  const a = applyPatch(BASE, [{ op: "insert_after", block_id: "k1", markdown: "After list." }]);
  assert.ok(a.markdown.includes("- [x] b\n```\n\nAfter list.\n\n### Sub {#h3}"));
  const b = applyPatch(BASE, [{ op: "insert_before", block_id: "h2", markdown: "Before one." }]);
  assert.ok(b.markdown.includes("Intro paragraph.\n\nBefore one.\n\n## One {#h2}"));
});

test("delete_block removes the block and collapses blank lines", () => {
  const r = applyPatch(BASE, [{ op: "delete_block", block_id: "k1" }]);
  assert.ok(r.markdown.includes("First body.\n\n### Sub {#h3}"));
  const p = parseNote(r.markdown);
  assert.ok(!p.blocks.some((b) => b.type === "component" && b.id === "k1"));
  const last = applyPatch(BASE, [{ op: "delete_block", block_id: "c1" }]);
  assert.ok(last.markdown.endsWith("Second body with word.\n"));
});

test("replace_section keeps the heading and replaces up to the next same-or-higher heading", () => {
  const r = applyPatch(BASE, [
    { op: "replace_section", heading_id: "h2", markdown: "Only this.\n\n```callout\nx\n```" },
  ]);
  assert.ok(r.markdown.includes("## One {#h2}\n\nOnly this.\n\n```callout id=c2\nx\n```\n\n## Two {#h4}"));
  assert.ok(!r.markdown.includes("### Sub"));
  const tail = applyPatch(BASE, [{ op: "replace_section", heading_id: "h4", markdown: "End." }]);
  assert.ok(tail.markdown.endsWith("## Two {#h4}\n\nEnd.\n"));
  const sub = applyPatch(BASE, [{ op: "replace_section", heading_id: "h3", markdown: "" }]);
  assert.ok(sub.markdown.includes("### Sub {#h3}\n\n## Two {#h4}"));
  expectError([{ op: "replace_section", heading_id: "c1", markdown: "x" }], "invalid", /not a heading/);
});

test("find_replace requires exactly one match unless all", () => {
  const r = applyPatch(BASE, [{ op: "find_replace", find: "Intro paragraph.", replace: "Intro!" }]);
  assert.ok(r.markdown.includes("# Title {#h1}\n\nIntro!\n\n## One"));
  expectError([{ op: "find_replace", find: "word", replace: "x" }], "ambiguous", /occurs 2 times/);
  expectError([{ op: "find_replace", find: "missing", replace: "x" }], "not_found", /not found/);
  expectError([{ op: "find_replace", find: "", replace: "x" }], "invalid", /must not be empty/);
  const all = applyPatch(BASE, [{ op: "find_replace", find: "word", replace: "term", all: true }]);
  assert.ok(!all.markdown.includes("word"));
  assert.equal(all.markdown.split("term").length, 3);
});

test("set_title rewrites the first H1 or inserts one", () => {
  const r = applyPatch(BASE, [{ op: "set_title", title: "Renamed" }]);
  assert.ok(r.markdown.startsWith("# Renamed {#h1}\n\nIntro paragraph."));
  const ins = applyPatch("Just text.\n", [{ op: "set_title", title: "New" }]);
  assert.equal(ins.markdown, "# New {#h1}\n\nJust text.\n");
  assert.equal(applyPatch("", [{ op: "set_title", title: "New" }]).markdown, "# New {#h1}\n");
});

test("toggle_check sets the nth item", () => {
  const r = applyPatch(BASE, [
    { op: "toggle_check", block_id: "k1", index: 0, checked: true },
    { op: "toggle_check", block_id: "k1", index: 1, checked: false },
  ]);
  assert.ok(r.markdown.includes("```checklist id=k1\n- [x] a\n- [ ] b\n```"));
  expectError([{ op: "toggle_check", block_id: "k1", index: 5, checked: true }], "invalid", /out of range/);
  expectError([{ op: "toggle_check", block_id: "c1", index: 0, checked: true }], "invalid", /not a checklist/);
});

test("unknown or stale block ids and bad ops throw", () => {
  expectError([{ op: "replace_block", block_id: "c9", markdown: "x" }], "unknown_block", /op 0: no block with id "c9"/);
  expectError(
    [
      { op: "delete_block", block_id: "k1" },
      { op: "toggle_check", block_id: "k1", index: 0, checked: true },
    ],
    "unknown_block",
    /op 1/,
  );
  expectError([{ op: "explode" } as never], "invalid", /unknown op/);
  expectError([{ op: "append", markdown: 3 } as never], "invalid", /must be a string/);
  try {
    applyPatch(BASE, [{ op: "delete_block", block_id: "zz" }]);
  } catch (err) {
    assert.ok(err instanceof PatchError);
    assert.equal(err.opIndex, 0);
    assert.equal(err.blockId, "zz");
  }
});

test("ops apply sequentially and see blocks created by earlier ops", () => {
  const r = applyPatch(BASE, [
    { op: "append", markdown: "```callout id=c7\nseven\n```" },
    { op: "replace_block", block_id: "c7", markdown: "```callout id=c7\nseven again\n```" },
  ]);
  assert.ok(r.markdown.endsWith("```callout id=c7\nseven again\n```\n"));
});

test("patches target blocks nested in columns", () => {
  const md = assignIds("````columns\n```callout\nleft\n```\n\n```callout\nright\n```\n````\n").markdown;
  const r = applyPatch(md, [
    { op: "replace_block", block_id: "c2", markdown: "```stats\nitems:\n  - label: n\n    value: 1\n```" },
  ]);
  assert.equal(
    r.markdown,
    "````columns id=col1\n```callout id=c1\nleft\n```\n\n```stats id=s1\nitems:\n  - label: n\n    value: 1\n```\n````\n",
  );
  const d = applyPatch(md, [{ op: "delete_block", block_id: "c1" }]);
  assert.equal(d.markdown, "````columns id=col1\n```callout id=c2\nright\n```\n````\n");
});
