import { test } from "node:test";
import assert from "node:assert/strict";
import { WIKILINK_RE, parseWikilink, prefixLinkSpace, renameLinkTarget, rewriteWikilinks } from "./index.js";

test("parseWikilink splits label, anchor, space prefix and title path", () => {
  assert.deepEqual(parseWikilink("Minne"), {
    raw: "Minne",
    head: "Minne",
    label: null,
    target: "Minne",
    space: null,
    path: ["Minne"],
    anchor: null,
  });
  const l = parseWikilink(" Work/Deep/Minne #h2 | the note ");
  assert.equal(l.raw, "Work/Deep/Minne #h2 | the note");
  assert.equal(l.target, "Work/Deep/Minne");
  assert.equal(l.path.join("/"), "Work/Deep/Minne");
  assert.equal(l.space, null);
  assert.equal(l.anchor, "h2");
  assert.equal(l.label, "the note");
});

test("parseWikilink takes the space prefix before the first colon, anchors before the first hash", () => {
  const l = parseWikilink("Work:Rust: ownership#d1|notes");
  assert.equal(l.space, "Work");
  assert.equal(l.target, "Work:Rust: ownership");
  assert.deepEqual(l.path, ["Rust: ownership"]);
  assert.equal(l.anchor, "d1");
  assert.equal(l.label, "notes");
});

test("parseWikilink tolerates empty label, anchor and target", () => {
  assert.equal(parseWikilink("A|").label, null);
  assert.equal(parseWikilink("A#").anchor, null);
  assert.equal(parseWikilink("").target, "");
  assert.deepEqual(parseWikilink(":x").path, ["x"]);
});

test("renameLinkTarget keeps prefix, path, anchor and label", () => {
  assert.equal(renameLinkTarget(parseWikilink("Old"), "New"), "New");
  assert.equal(renameLinkTarget(parseWikilink("Old|lbl"), "New"), "New|lbl");
  assert.equal(renameLinkTarget(parseWikilink("Old#h2"), "New"), "New#h2");
  assert.equal(renameLinkTarget(parseWikilink("P/Old#h2|lbl"), "New"), "P/New#h2|lbl");
  assert.equal(renameLinkTarget(parseWikilink("Work:Old"), "New"), "Work:New");
});

test("prefixLinkSpace turns a same-space link into a space-prefixed one", () => {
  assert.equal(prefixLinkSpace(parseWikilink("Minne"), "Notes"), "Notes:Minne");
  assert.equal(prefixLinkSpace(parseWikilink("Minne#h1|lbl"), "Notes"), "Notes:Minne#h1|lbl");
  assert.equal(prefixLinkSpace(parseWikilink("P/C"), "Notes"), "Notes:P/C");
  assert.equal(prefixLinkSpace(parseWikilink("Other:Minne"), "Notes"), "Other:Minne");
});

test("WIKILINK_RE captures full inner text and never crosses a line", () => {
  const hits = [..."see [[A|b]] and [[C]]\nno [[D]] here".matchAll(WIKILINK_RE)];
  assert.deepEqual(
    hits.map((m) => m[0]),
    ["[[A|b]]", "[[C]]", "[[D]]"],
  );
  assert.equal(hits[0]![1], "A|b");
  assert.equal(
    rewriteWikilinks("[[broken\nlink]] stays", () => "x"),
    "[[broken\nlink]] stays",
  );
});

test("rewriteWikilinks rewrites prose, text components and YAML, never code", () => {
  const md = `Intro [[Old]] twice [[Old]] and [[Old|keep label]] plus \`[[Old]]\`.

## Heading with [[Old]] {#h1}

\`\`\`ts
const x = "[[Old]]";
\`\`\`

\`\`\`callout id=c1 tone=info title="About [[Old]]"
In the body: [[Old]].
\`\`\`

\`\`\`mermaid id=m1
graph TD; "[[Old]]"-->x;
\`\`\`

\`\`\`decision id=d1
question: choose [[Old]]
note: |
  see [[Old]]
\`\`\`

- list [[Old]]
`;
  const out = rewriteWikilinks(md, (inner) => {
    const l = parseWikilink(inner);
    return l.target === "Old" ? renameLinkTarget(l, "New") : null;
  });
  assert.ok(out.includes("Intro [[New]] twice [[New]] and [[New|keep label]] plus `[[Old]]`."), `prose: ${out}`);
  assert.ok(out.includes("## Heading with [[Old]] {#h1}"), "heading must keep its text");
  assert.ok(out.includes('const x = "[[Old]]";'), "code fences must be left alone");
  assert.ok(out.includes('title="About [[Old]]"'), "info-string props are not link regions");
  assert.ok(out.includes("In the body: [[New]]."), "callout body must be rewritten");
  assert.ok(out.includes('graph TD; "[[Old]]"-->x;'), "mermaid is code");
  assert.ok(out.includes("question: choose [[New]]"), "YAML strings must be rewritten");
  assert.ok(out.includes("- list [[New]]"), "list prose must be rewritten");
});

test("rewriteWikilinks reaches into columns and keeps untouched links", () => {
  const md = "````columns id=col1\n```callout\n[[Alpha]]\n```\n\n`[[Beta]]` in prose, [[Gamma]] stands.\n````\n";
  const out = rewriteWikilinks(md, (inner) => (inner === "Alpha" ? "A2" : inner === "Beta" ? null : null));
  assert.ok(out.includes("[[A2]]"), out);
  assert.ok(out.includes("`[[Beta]]`"), out);
  assert.ok(out.includes("[[Gamma]] stands"), out);
});

test("rewriteWikilinks on plain text with no components still works", () => {
  assert.equal(
    rewriteWikilinks("a [[x]] b", () => "y"),
    "a [[y]] b",
  );
});
