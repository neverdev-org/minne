import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chunkNote,
  parseNote,
  assignIds,
  toPlainText,
  splitText,
  COMPONENT_GUIDE,
  COMPONENT_GUIDE_SUMMARY,
} from "./index.js";

test("chunks sections and components in document order", () => {
  const md = assignIds(`Preamble [[Link]].

# Title

Intro with **bold**.

- item one
- item two

\`\`\`decision
question: Which?
options:
  - id: a
    label: Alpha
    note: fast
  - id: b
    label: Beta
chosen: a
rationale: Because.
\`\`\`

After decision.

## Numbers

\`\`\`stats
items:
  - label: Notes
    value: 12
    delta: +3
\`\`\`

\`\`\`chart
type: line
title: Growth
x: [a, b]
series:
  - name: s1
    data: [1, 2]
\`\`\`

\`\`\`table
| h1 | h2 |
|---|---|
| x | y |
\`\`\`

\`\`\`timeline
items:
  - date: 2026-01-01
    title: Start
    status: done
\`\`\`

\`\`\`mermaid
graph TD; A-->B
\`\`\`
`).markdown;
  const chunks = chunkNote(parseNote(md));
  assert.deepEqual(
    chunks.map((c) => c.ord),
    chunks.map((_, i) => i),
  );
  assert.deepEqual(
    chunks.map((c) => c.blockId),
    [null, "h1", "d1", "h1", "h2", "s1", "ch1", "tb1", "tl1", "m1"],
  );
  assert.equal(chunks[0]!.text, "Preamble [[Link]].");
  assert.equal(chunks[1]!.text, "Title\nIntro with bold.\n- item one\n- item two");
  assert.equal(chunks[2]!.text, "Which?\n- Alpha — fast\n- Beta\nChosen: Alpha\nBecause.");
  assert.equal(chunks[3]!.text, "After decision.");
  assert.equal(chunks[5]!.text, "Notes 12 (+3)");
  assert.equal(chunks[6]!.text, "Growth\nline chart: s1\nx: a, b");
  assert.equal(chunks[7]!.text, "h1 | h2\nx | y");
  assert.equal(chunks[8]!.text, "2026-01-01: Start (done)");
  assert.equal(chunks[9]!.text, "graph TD; A-->B");
});

test("columns children chunk on their own; errored blocks use the body", () => {
  const md = assignIds(
    "## S\n\n````columns\n```callout title=T\nleft\n```\n\nmiddle\n````\n\n```callout tone=bad\nbroken\n```\n",
  ).markdown;
  const chunks = chunkNote(parseNote(md));
  assert.deepEqual(
    chunks.map((c) => [c.blockId, c.text]),
    [
      ["h1", "S"],
      ["c1", "T\nleft"],
      ["h1", "middle"],
      ["c2", "broken"],
    ],
  );
});

test("long chunks are split", () => {
  const para = "word ".repeat(100).trim();
  const md = Array.from({ length: 6 }, () => para).join("\n\n");
  const chunks = chunkNote(parseNote(md));
  assert.ok(chunks.length >= 3);
  for (const c of chunks) {
    assert.ok(c.text.length <= 1200);
    assert.equal(c.blockId, null);
  }
  assert.equal(splitText("short").length, 1);
  assert.equal(splitText("x".repeat(3000)).length, 3);
});

test("toPlainText covers block kinds", () => {
  const p = parseNote(
    "## Head {#h1}\n\nA *b* `c`\n\n```checklist id=k1\n- [ ] do\n```\n\n```cards id=cd1\nitems:\n  - title: T\n    body: B\n```\n",
  );
  assert.deepEqual(p.blocks.map(toPlainText), ["Head", "A b c", "[ ] do", "T: B"]);
});

test("guide texts are present and bounded", () => {
  assert.ok(COMPONENT_GUIDE.split("\n").length <= 175);
  assert.ok(COMPONENT_GUIDE_SUMMARY.split("\n").length <= 30);
  for (const name of [
    "callout",
    "checklist",
    "table",
    "mermaid",
    "decision",
    "timeline",
    "cards",
    "stats",
    "chart",
    "columns",
  ]) {
    assert.ok(COMPONENT_GUIDE.includes(`### ${name}`), name);
    assert.ok(COMPONENT_GUIDE_SUMMARY.includes(name), name);
  }
  assert.ok(COMPONENT_GUIDE.includes("find_replace"));
  // Every example fence in the guide parses without errors.
  const examples = COMPONENT_GUIDE.slice(
    COMPONENT_GUIDE.indexOf("## Components"),
    COMPONENT_GUIDE.indexOf("## Block ids"),
  );
  const parsed = parseNote(assignIds(examples).markdown);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.blocks.filter((b) => b.type === "component").length, 10);
});
