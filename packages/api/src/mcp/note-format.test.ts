import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Block } from "../notes/core";
import {
  componentLabel,
  formatOutline,
  formatTree,
  paginateBlocks,
  proseSummary,
  selectBlocks,
  wrapNoteContent,
} from "./note-format";

const blocks: Block[] = [
  { type: "heading", id: "h1", depth: 1, text: "Minne auth", raw: "# Minne auth {#h1}" },
  { type: "markdown", raw: "Some intro prose." },
  { type: "heading", id: "h2", depth: 2, text: "Auth", raw: "## Auth {#h2}" },
  {
    type: "component",
    id: "d1",
    name: "decision",
    props: { question: "How do clients authenticate?", options: [] },
    body: "question: How do clients authenticate?",
    raw: "```decision id=d1\nquestion: How do clients authenticate?\n```",
  },
  {
    type: "component",
    id: "c1",
    name: "callout",
    props: { tone: "warning" },
    body: "Claude needs DCR.\nSecond line.",
    raw: "```callout id=c1 tone=warning\nClaude needs DCR.\nSecond line.\n```",
  },
  {
    type: "component",
    id: "k1",
    name: "checklist",
    props: {
      items: [
        { text: "a", checked: true },
        { text: "b", checked: false },
      ],
    },
    body: "- [x] a\n- [ ] b",
    raw: "```checklist id=k1\n- [x] a\n- [ ] b\n```",
  },
  { type: "markdown", raw: "Trailing prose." },
];

describe("formatOutline", () => {
  it("lists headings with ids and components with labels", () => {
    assert.deepEqual(formatOutline(blocks), [
      "# Minne auth {#h1}",
      "## Auth {#h2}",
      "  d1 decision: How do clients authenticate?",
      "  c1 callout: Claude needs DCR.",
      "  k1 checklist: 1/2 done",
    ]);
  });
  it("labels invalid components and nested columns", () => {
    const col: Block = {
      type: "component",
      id: "o1",
      name: "columns",
      props: { count: 2 },
      body: "",
      raw: "",
      children: [
        { type: "component", id: "x1", name: "bogus", props: null, body: "", raw: "", error: "unknown component" },
      ],
    };
    assert.deepEqual(formatOutline([col]), ["  o1 columns: 1 blocks", "      x1 bogus (invalid: unknown component)"]);
    assert.equal(componentLabel(col.children![0] as never), "bogus (invalid: unknown component)");
  });
});

describe("proseSummary / wrapNoteContent", () => {
  it("joins prose only and truncates", () => {
    assert.equal(proseSummary(blocks), "Some intro prose.\nTrailing prose.");
    assert.equal(proseSummary(blocks, 10), "Some intr…");
  });
  it("wraps content with provenance", () => {
    assert.equal(
      wrapNoteContent("n1", 'cli"x', "hello"),
      `<note_content note_id="n1" written_by="cli'x">\nhello\n</note_content>`,
    );
  });
});

describe("paginateBlocks / selectBlocks", () => {
  it("pages by block count and reports next page", () => {
    const p1 = paginateBlocks(blocks, 1, 3);
    assert.equal(p1.blocks.length, 3);
    assert.equal(p1.totalPages, 3);
    assert.equal(p1.nextPage, 2);
    const p3 = paginateBlocks(blocks, 3, 3);
    assert.equal(p3.blocks.length, 1);
    assert.equal(p3.nextPage, null);
    assert.equal(paginateBlocks(blocks, 99, 3).page, 3);
  });
  it("cuts a page at the character cap but always returns one block", () => {
    const page = paginateBlocks(blocks, 1, 10, 30);
    assert.equal(page.truncated, true);
    assert.ok(page.blocks.length >= 1 && page.blocks.length < blocks.length);
  });
  it("selects blocks by id in document order", () => {
    assert.deepEqual(
      selectBlocks(blocks, ["k1", "h2", "nope"]).map((b) => (b.type === "markdown" ? "" : b.id)),
      ["h2", "k1"],
    );
  });
});

describe("formatTree", () => {
  it("indents children", () => {
    assert.deepEqual(formatTree([{ id: "a", title: "A", children: [{ id: "b", title: "B", children: [] }] }]), [
      "- A (a)",
      "  - B (b)",
    ]);
  });
});
