import { test } from "node:test";
import assert from "node:assert/strict";
import { assignIds, parseNote } from "./index.js";

test("assigns missing ids with the lowest free number and keeps valid ones", () => {
  const md = `# Title

## Keep {#h5}

\`\`\`callout tone=tip
a
\`\`\`

\`\`\`callout id=c2
b
\`\`\`

\`\`\`callout
c
\`\`\`

\`\`\`table
| a |
|---|
\`\`\`

\`\`\`timeline
items:
  - title: t
\`\`\`
`;
  const r = assignIds(md);
  assert.deepEqual(r.renamed, []);
  assert.deepEqual(
    r.assigned.map((a) => a.id),
    ["h1", "c1", "c3", "tb1", "tl1"],
  );
  assert.ok(r.markdown.includes("# Title {#h1}\n"));
  assert.ok(r.markdown.includes("## Keep {#h5}\n"));
  assert.ok(r.markdown.includes("```callout id=c1 tone=tip\n"));
  assert.ok(r.markdown.includes("```callout id=c3\nc\n"));
  assert.ok(r.markdown.includes("```table id=tb1\n"));
  assert.ok(r.markdown.includes("```timeline id=tl1\n"));
  // Bodies and everything else untouched.
  assert.equal(r.markdown.replace(/ \{#h1\}| id=c1| id=c3| id=tb1| id=tl1/g, ""), md);
});

test("renames duplicates and invalid ids", () => {
  const md =
    "## A {#h1}\n\n## B {#h1}\n\n```callout id=Bad!\nx\n```\n\n```callout id=c1\ny\n```\n\n```callout id=c1\nz\n```\n";
  const r = assignIds(md);
  assert.deepEqual(r.renamed, [
    { from: "h1", to: "h2" },
    { from: "Bad!", to: "c2" },
    { from: "c1", to: "c3" },
  ]);
  assert.deepEqual(r.assigned, []);
  assert.equal(
    r.markdown,
    "## A {#h1}\n\n## B {#h2}\n\n```callout id=c2\nx\n```\n\n```callout id=c1\ny\n```\n\n```callout id=c3\nz\n```\n",
  );
});

test("is idempotent", () => {
  const md = "# T\n\nText\n\n```decision\nquestion: q\noptions:\n  - label: a\n```\n";
  const once = assignIds(md);
  const twice = assignIds(once.markdown);
  assert.equal(twice.markdown, once.markdown);
  assert.deepEqual(twice.assigned, []);
  assert.deepEqual(twice.renamed, []);
});

test("handles setext headings, closing hashes and tilde fences", () => {
  const r = assignIds("Setext\n======\n\n## Closed ##\n\n~~~callout\nx\n~~~\n");
  assert.equal(r.markdown, "Setext {#h1}\n======\n\n## Closed {#h2} ##\n\n~~~callout id=c1\nx\n~~~\n");
  const p = parseNote(r.markdown);
  assert.deepEqual(
    p.blocks.map((b) => (b.type === "markdown" ? "" : b.id)),
    ["h1", "h2", "c1"],
  );
});

test("nested columns children get ids in the note-wide namespace", () => {
  const md = "```callout id=c1\nout\n```\n\n````columns\n```callout\nin\n```\n\n### Inner\n````\n";
  const r = assignIds(md);
  assert.equal(
    r.markdown,
    "```callout id=c1\nout\n```\n\n````columns id=col1\n```callout id=c2\nin\n```\n\n### Inner {#h1}\n````\n",
  );
  assert.equal(assignIds(r.markdown).markdown, r.markdown);
  const col = parseNote(r.markdown).blocks[1]!;
  assert.equal(col.type, "component");
  if (col.type === "component")
    assert.deepEqual(
      col.children!.map((c) => (c.type === "markdown" ? "" : c.id)),
      ["c2", "h1"],
    );
});

test("does not touch unknown fences or code blocks", () => {
  const md = "```ts\nlet a;\n```\n\n```nope id=x\n?\n```\n";
  assert.equal(assignIds(md).markdown, md);
});
