import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNote, assignIds, validateComponent } from "./index.js";

const EXAMPLE = `## Auth {#h1}

\`\`\`callout id=c1 tone=warning title="Heads up"
Claude and ChatGPT need dynamic client registration.
\`\`\`

\`\`\`decision id=d1
question: How do clients authenticate?
options:
  - id: authentik
    label: Authentik
    note: check DCR support first
  - id: builtin
    label: Built-in OAuth
    note: less work for one user
chosen: builtin
\`\`\`
`;

test("parses the CLAUDE.md example", () => {
  const p = parseNote(EXAMPLE);
  assert.equal(p.title, null);
  assert.equal(p.errors.length, 0);
  assert.equal(p.blocks.length, 3);
  const [h, c, d] = p.blocks;
  assert.deepEqual(h, { type: "heading", id: "h1", depth: 2, text: "Auth", raw: "## Auth {#h1}" });
  assert.equal(c!.type, "component");
  if (c!.type !== "component" || d!.type !== "component") throw new Error("unreachable");
  assert.equal(c.id, "c1");
  assert.equal(c.name, "callout");
  assert.deepEqual(c.props, { tone: "warning", title: "Heads up" });
  assert.equal(c.body, "Claude and ChatGPT need dynamic client registration.");
  assert.equal(d.id, "d1");
  assert.equal((d.props as { chosen: string }).chosen, "builtin");
  assert.equal((d.props as { options: unknown[] }).options.length, 2);
  assert.deepEqual(p.outline, [{ id: "h1", depth: 2, text: "Auth", blockIds: ["c1", "d1"] }]);
  // raw slices are exact source slices
  for (const b of p.blocks) assert.ok(EXAMPLE.includes(b.raw));
});

test("title, prose coalescing and raw round-trip", () => {
  const md = `# Title {#h1}

Para one.

- a list
- more

> quote

\`\`\`ts
code();
\`\`\`

| a | b |
|---|---|
| 1 | 2 |

---

<div>html stays text</div>

## Next {#h2}

Tail.
`;
  const p = parseNote(md);
  assert.equal(p.title, "Title");
  assert.deepEqual(
    p.blocks.map((b) => b.type),
    ["heading", "markdown", "heading", "markdown"],
  );
  const prose = p.blocks[1]!;
  assert.equal(prose.type, "markdown");
  assert.equal(prose.raw, md.slice(md.indexOf("Para one."), md.indexOf("</div>") + "</div>".length));
  for (const b of p.blocks) assert.ok(md.includes(b.raw), `raw not in source: ${b.raw}`);
});

test("setext headings and closing hashes", () => {
  const p = parseNote(`Setext {#h1}\n=====\n\n## Closed {#h2} ##\n`);
  assert.equal(p.blocks[0]!.type, "heading");
  assert.equal((p.blocks[0] as { text: string }).text, "Setext");
  assert.equal((p.blocks[0] as { id: string }).id, "h1");
  assert.equal((p.blocks[1] as { text: string }).text, "Closed");
  assert.equal((p.blocks[1] as { id: string }).id, "h2");
});

test("heading without id has empty id", () => {
  const p = parseNote("## No id\n");
  assert.deepEqual(p.blocks[0], { type: "heading", id: "", depth: 2, text: "No id", raw: "## No id" });
});

test("text components: checklist, table, mermaid", () => {
  const md = `\`\`\`checklist id=k1
- [x] done
- [ ] todo
  - [ ] nested
\`\`\`

\`\`\`table id=tb1
| Name | **Bold** |
|---|---|
| a | b |
| c |  |
\`\`\`

\`\`\`mermaid id=m1
flowchart LR
  A --> B
\`\`\`
`;
  const p = parseNote(md);
  assert.equal(p.errors.length, 0, JSON.stringify(p.errors));
  const [k, t, m] = p.blocks as Extract<(typeof p.blocks)[number], { type: "component" }>[];
  assert.deepEqual(k!.props, {
    items: [
      { text: "done", checked: true },
      { text: "todo", checked: false },
      { text: "nested", checked: false },
    ],
  });
  assert.deepEqual(t!.props, {
    header: ["Name", "**Bold**"],
    rows: [
      ["a", "b"],
      ["c", ""],
    ],
  });
  assert.deepEqual(m!.props, {});
  assert.equal(m!.body, "flowchart LR\n  A --> B");
});

test("invalid components fail soft", () => {
  const md = `\`\`\`callout id=c1 tone=loud
hi
\`\`\`

\`\`\`checklist id=k1
- plain item
\`\`\`

\`\`\`decision id=d1
question: Q
options:
  - label: A
chosen: Z
\`\`\`

\`\`\`chart id=ch1
type: bar
x: [a, b]
series:
  - name: s
    data: [1]
\`\`\`

\`\`\`stats id=s1
items: [
\`\`\`

\`\`\`mermaid id=m1
\`\`\`

\`\`\`nope id=x1
?
\`\`\`
`;
  const p = parseNote(md);
  const errs = Object.fromEntries(p.errors.map((e) => [e.blockId, e.message]));
  // The received value is part of the wording models act on; zod v4 only supplies it with reportInput.
  assert.match(errs.c1!, /tone: must be one of info\|tip\|warning\|danger\|note \(got "loud"\)/);
  assert.match(errs.k1!, /not a task item/);
  assert.match(errs.d1!, /chosen: "Z" matches no option/);
  assert.match(errs.ch1!, /series "s" has 1 values but x has 2/);
  assert.match(errs.s1!, /invalid YAML/);
  assert.match(errs.m1!, /mermaid source/);
  assert.match(errs.x1!, /unknown component "nope"/);
  for (const b of p.blocks) {
    assert.equal(b.type, "component");
    if (b.type === "component") {
      assert.equal(b.props, null);
      assert.ok(b.error);
      assert.ok(md.includes(b.raw));
    }
  }
});

test("plain code fences are prose, even with meta", () => {
  const p = parseNote('```ts title="x.ts"\nlet a = 1;\n```\n');
  assert.equal(p.blocks.length, 1);
  assert.equal(p.blocks[0]!.type, "markdown");
});

test("structured components merge info-string scalars (body wins) and coerce numbers", () => {
  const p = parseNote(
    "```cards id=cd1 columns=3\nitems:\n  - title: A\n```\n\n```chart id=ch1 title=Info type=bar\ntitle: Body\nx: [1, 2]\nseries:\n  - name: n\n    data: [1, 2]\n```\n",
  );
  assert.equal(p.errors.length, 0, JSON.stringify(p.errors));
  const [cards, chart] = p.blocks as { props: Record<string, unknown> }[];
  assert.equal(cards!.props.columns, 3);
  assert.equal(chart!.props.title, "Body");
  assert.deepEqual(chart!.props.x, ["1", "2"]);
});

test("columns nest blocks and reject nested columns", () => {
  const md = `\`\`\`\`columns id=col1 count=2
\`\`\`callout id=c1
left
\`\`\`

Right prose.

\`\`\`\`columns id=col2
inner
\`\`\`\`
\`\`\`\`
`;
  const p = parseNote(md);
  const col = p.blocks[0]!;
  assert.equal(col.type, "component");
  if (col.type !== "component") return;
  assert.deepEqual(col.props, { count: 2 });
  assert.equal(col.children!.length, 3);
  assert.equal(col.children![0]!.type, "component");
  assert.equal(col.children![1]!.type, "markdown");
  const inner = col.children![2]!;
  assert.equal(inner.type, "component");
  if (inner.type === "component") assert.match(inner.error!, /columns cannot contain columns/);
  assert.deepEqual(p.outline, []);
});

test("wikilinks come from prose, text components and YAML fields, not from code", () => {
  const md = `Intro [[A]] and [[B|alias]] and \`[[C]]\` and [[A]].

\`\`\`ts
[[D]]
\`\`\`

\`\`\`callout id=c1
See [[E]].
\`\`\`

\`\`\`checklist id=k1
- [ ] do [[G]]
\`\`\`

\`\`\`mermaid id=m1
graph TD; [[H]]-->x;
\`\`\`

\`\`\`decision id=d1
question: "[[F]] worth it?"
options:
  - label: x
    note: like [[I]]
\`\`\`
`;
  const links = parseNote(md).links;
  const byRaw = new Map(links.map((l) => [l.raw, l.blockId]));
  assert.deepEqual([...byRaw.entries()].sort(), [
    ["A", null],
    ["B|alias", null],
    ["E", "c1"],
    ["F", "d1"],
    ["G", "k1"],
    ["I", "d1"],
  ]);
  const alias = links.find((l) => l.raw === "B|alias")!;
  assert.equal(alias.target, "B");
  assert.equal(alias.label, "alias");
});

test("parseNote(assignIds(md).markdown) round-trips raw slices", () => {
  const md = `# T\n\nProse.\n\n## S\n\n\`\`\`callout\nhi\n\`\`\`\n\n\`\`\`\`columns\n\`\`\`stats\nitems:\n  - label: a\n    value: 1\n\`\`\`\n\`\`\`\`\n`;
  const { markdown } = assignIds(md);
  const p = parseNote(markdown);
  let cursor = 0;
  const check = (blocks: typeof p.blocks) => {
    for (const b of blocks) {
      const at = markdown.indexOf(b.raw, cursor);
      assert.ok(at >= 0, `raw missing at/after ${cursor}: ${b.raw}`);
      if (b.type === "component" && b.children) {
        cursor = at;
        check(b.children);
      }
      cursor = at + b.raw.length;
    }
  };
  check(p.blocks);
  assert.ok(p.blocks.every((b) => b.type === "markdown" || b.id));
});

test("validateComponent lists failing paths", () => {
  const r = validateComponent("timeline", { items: [{ title: "x", status: "later" }, { body: "no title" }], extra: 1 });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.error, /items\[0\]\.status: must be one of done\|current\|upcoming/);
    assert.match(r.error, /items\[1\]\.title is required/);
    assert.match(r.error, /unknown key "extra"/);
  }
  const ok = validateComponent("callout", {});
  assert.deepEqual(ok, { ok: true, props: { tone: "info" } });
  assert.equal(validateComponent("bogus", {}).ok, false);
});

test("stats tones: good/bad/neutral plus aliases, callout tones still accepted", () => {
  const md =
    "```stats\nitems:\n  - label: a\n    value: 1\n    tone: success\n  - label: b\n    value: 2\n    tone: bad\n  - label: c\n    value: 3\n    tone: tip\n```\n";
  const note = parseNote(md);
  const block = note.blocks[0];
  assert.equal(block.type, "component");
  if (block.type !== "component") return;
  assert.equal(block.error, undefined);
  const items = (block.props as { items: { tone?: string }[] }).items;
  assert.deepEqual(
    items.map((i) => i.tone),
    ["good", "bad", "tip"],
  );
  const bad = parseNote("```stats\nitems:\n  - label: a\n    value: 1\n    tone: amazing\n```\n");
  assert.equal(bad.errors.length, 1);
  assert.match(bad.errors[0].message, /tone/);
});

test("callout: props written on the first body lines are lifted into the info string, with a warning", () => {
  const md = `\`\`\`callout id=c1
tone="tip"
title="Rendered with a callout"
If you can see this box styled as a tip, callouts are working.
\`\`\`
`;
  const p = parseNote(md);
  assert.equal(p.errors.length, 0);
  const c = p.blocks[0];
  assert.equal(c.type, "component");
  if (c.type !== "component") return;
  assert.deepEqual(c.props, { tone: "tip", title: "Rendered with a callout" });
  assert.equal(c.body, "If you can see this box styled as a tip, callouts are working.");
  assert.ok(c.raw.includes('tone="tip"'), "the author's markdown is kept as written");
  assert.equal(p.warnings.length, 1);
  assert.equal(p.warnings[0].blockId, "c1");
  assert.match(p.warnings[0].message, /tone, title written in the body/);
  assert.match(p.warnings[0].message, /```callout tone=tip title="Rendered with a callout"/);
});

test("callout: YAML-style `key: value` lines are lifted too; the info string wins when both are given", () => {
  const p = parseNote("```callout id=c1 tone=warning\ntone: tip\ntitle: Careful\n\nBody.\n```\n");
  const c = p.blocks[0];
  if (c.type !== "component") throw new Error("component expected");
  // tone was already set on the fence line, so the body's `tone:` line is prose and nothing is lifted after it.
  assert.deepEqual(c.props, { tone: "warning" });
  assert.equal(c.body, "tone: tip\ntitle: Careful\n\nBody.");
  assert.equal(p.warnings.length, 0);
  const q = parseNote("```callout id=c1\ntitle: Careful\n\nBody.\n```\n");
  const d = q.blocks[0];
  if (d.type !== "component") throw new Error("component expected");
  assert.deepEqual(d.props, { tone: "info", title: "Careful" });
  assert.equal(d.body, "Body.");
  assert.equal(q.warnings.length, 1);
});

test("lifting stops at the first line that is not a known prop, and never touches structured components", () => {
  const p = parseNote("```callout id=c1\nNote: this stays prose\ntone: tip\n```\n");
  const c = p.blocks[0];
  if (c.type !== "component") throw new Error("component expected");
  assert.deepEqual(c.props, { tone: "info" });
  assert.equal(c.body, "Note: this stays prose\ntone: tip");
  assert.equal(p.warnings.length, 0);
  const q = parseNote("```decision id=d1\nquestion: Which?\noptions:\n  - label: A\n```\n");
  assert.equal(q.errors.length, 0);
  assert.equal(q.warnings.length, 0);
});

test("an unquoted multi-word value gets a hint about quoting", () => {
  const p = parseNote("```callout id=c1 tone=tip title=Two words\nBody.\n```\n");
  assert.equal(p.errors.length, 1);
  assert.match(p.errors[0].message, /unknown key "words"/);
  assert.match(p.errors[0].message, /needs quotes: title="Two words"/);
});
