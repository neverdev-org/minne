import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseWikilink, rewriteWikilinks, type Block } from "./core";
import {
  groupRawTargets,
  linkContext,
  linkVisible,
  renameTransform,
  resolveAnchorInBlocks,
  resolveWikilinkTarget,
  type LinkCandidate,
  type LinkQueries,
} from "./wikilinks";

/* ---- fake database ---- */

interface FakeNote extends LinkCandidate {
  spaceId: string;
  parentId: string | null;
}

function makeQueries(notes: FakeNote[], spaces: { id: string; name: string; slug: string }[]): LinkQueries {
  const ci = (s: string) => s.trim().toLowerCase();
  const at = (spaceId: string, title: string) =>
    notes.filter((n) => n.spaceId === spaceId && ci(n.title) === ci(title));
  return {
    byTitle: async (spaceId, title) => at(spaceId, title),
    byTitleUnder: async (spaceId, parentId, title) => at(spaceId, title).filter((n) => n.parentId === parentId),
    spaceByName: async (ref) =>
      spaces.filter((s) => ci(s.name) === ci(ref) || s.slug === ci(ref)).map((s) => ({ id: s.id })),
  };
}

const OWN = "space-own";
const OTHER = "space-other";

const base: FakeNote[] = [
  { id: "a", spaceId: OWN, parentId: null, title: "Minne" },
  { id: "b", spaceId: OWN, parentId: null, title: "Projects" },
  { id: "p", spaceId: OWN, parentId: "b", title: "Auth" },
  { id: "d", spaceId: OTHER, parentId: null, title: "Minne" },
  { id: "e", spaceId: OTHER, parentId: null, title: "Roadmap" },
  { id: "h", spaceId: OTHER, parentId: "e", title: "Phase 1" },
];
const spaces = [
  { id: OTHER, name: "Work Deep", slug: "work-deep" },
  { id: OWN, name: "Notes", slug: "notes" },
];

const q = (extra: FakeNote[] = []) => makeQueries([...base, ...extra], spaces);
const link = (inner: string) => parseWikilink(inner);

describe("resolveWikilinkTarget", () => {
  it("resolves an exact title in the own space, case-insensitively", async () => {
    assert.deepEqual(await resolveWikilinkTarget(link("minne"), OWN, q()), {
      noteId: "a",
      spaceId: OWN,
      reason: null,
      candidates: [],
    });
  });

  it("reports ambiguity with candidate titles when the exact title matches several notes", async () => {
    const r = await resolveWikilinkTarget(
      link("Minne"),
      OWN,
      q([{ id: "x", spaceId: OWN, parentId: null, title: "minne" }]),
    );
    assert.equal(r.noteId, null);
    assert.equal(r.reason, "ambiguous");
    assert.deepEqual(r.candidates.sort(), ["Minne", "minne"]);
  });

  it("disambiguates an ambiguous title with a title path", async () => {
    const queries = q([
      { id: "x", spaceId: OWN, parentId: null, title: "minne" },
      { id: "p2", spaceId: OWN, parentId: "b", title: "Minne" },
    ]);
    const r = await resolveWikilinkTarget(link("Projects/Minne"), OWN, queries);
    assert.equal(r.noteId, "p2");
    assert.equal(r.spaceId, OWN);
    assert.equal(r.reason, null);
  });

  it("resolves a title path when the full target is no title", async () => {
    const r = await resolveWikilinkTarget(link("Projects/Auth"), OWN, q());
    assert.equal(r.noteId, "p");
    assert.equal(r.spaceId, OWN);
  });

  it("falls back to the space prefix in order: exact title, then path, inside the named space", async () => {
    assert.equal((await resolveWikilinkTarget(link("Work Deep:Roadmap"), OWN, q())).noteId, "e");
    assert.equal((await resolveWikilinkTarget(link("work-deep:Roadmap"), OWN, q())).noteId, "e");
    assert.equal((await resolveWikilinkTarget(link("Work Deep:Roadmap/Phase 1"), OWN, q())).noteId, "h");
    assert.equal((await resolveWikilinkTarget(link("Notes:Minne"), OWN, q())).noteId, "a");
  });

  it("prefers a same-space exact title over the space prefix", async () => {
    // A note literally titled "Work Deep:Minne" in the own space wins: exact title is tried first.
    const r = await resolveWikilinkTarget(
      link("Work Deep:Minne"),
      OWN,
      q([{ id: "i", spaceId: OWN, parentId: null, title: "Work Deep:Minne" }]),
    );
    assert.equal(r.noteId, "i");
    assert.equal(r.spaceId, OWN);
  });

  it("returns not_found for unknown or empty targets and unknown space prefixes", async () => {
    assert.equal((await resolveWikilinkTarget(link("Ghost"), OWN, q())).reason, "not_found");
    assert.equal((await resolveWikilinkTarget(link(""), OWN, q())).reason, "not_found");
    assert.equal((await resolveWikilinkTarget(link("Nope:Minne"), OWN, q())).reason, "not_found");
    assert.equal((await resolveWikilinkTarget(link("Projects/Nothing"), OWN, q())).reason, "not_found");
  });
});

describe("resolveAnchorInBlocks", () => {
  const blocks: Block[] = [
    { type: "heading", id: "h1", depth: 2, text: "Auth Flow", raw: "## Auth Flow {#h1}" },
    { type: "component", id: "d1", name: "decision", props: {}, body: "", raw: "" },
    {
      type: "component",
      id: "col1",
      name: "columns",
      props: {},
      body: "",
      raw: "",
      children: [{ type: "heading", id: "h2", depth: 3, text: "Deep", raw: "" }],
    },
  ];

  it("matches a block id, including inside columns", () => {
    assert.equal(resolveAnchorInBlocks(blocks, "h1"), "h1");
    assert.equal(resolveAnchorInBlocks(blocks, "d1"), "d1");
    assert.equal(resolveAnchorInBlocks(blocks, "h2"), "h2");
  });

  it("matches heading text case-insensitively and trims", () => {
    assert.equal(resolveAnchorInBlocks(blocks, "auth flow"), "h1");
    assert.equal(resolveAnchorInBlocks(blocks, " Auth Flow "), "h1");
  });

  it("returns null for unknown anchors and no anchor", () => {
    assert.equal(resolveAnchorInBlocks(blocks, "zz9"), null);
    assert.equal(resolveAnchorInBlocks(blocks, "Not a heading"), null);
    assert.equal(resolveAnchorInBlocks(blocks, null), null);
  });
});

describe("linkContext", () => {
  const md = "# T\n\nSee [[Minne]] in prose.\n\n```callout id=c1\nInside the [[Minne|callout link]].\n```\n";
  const blocks: Block[] = [
    { type: "heading", id: "h1", depth: 1, text: "T", raw: "# T" },
    { type: "markdown", raw: "See [[Minne]] in prose." },
    {
      type: "component",
      id: "c1",
      name: "callout",
      props: {},
      body: "Inside the [[Minne|callout link]].",
      raw: "```callout id=c1\nInside the [[Minne|callout link]].\n```",
    },
  ];

  it("takes the component raw for links inside a block", () => {
    assert.equal(
      linkContext(md, blocks, "c1", "Minne|callout link"),
      "```callout id=c1 Inside the [[Minne|callout link]]. ```",
    );
  });

  it("takes the line for prose links and falls back case-insensitively", () => {
    assert.equal(linkContext(md, blocks, "", "Minne"), "See [[Minne]] in prose.");
    assert.equal(linkContext("# T\n\nsee the [[ minne ]] note.", [], "", "minne"), "see the [[ minne ]] note.");
  });

  it("returns empty when the link cannot be found", () => {
    assert.equal(linkContext("nothing here", [], "c9", "Ghost"), "");
  });
});

describe("groupRawTargets", () => {
  it("groups raw targets per source note", () => {
    const map = groupRawTargets([
      { fromNoteId: "n1", rawTarget: "A" },
      { fromNoteId: "n1", rawTarget: "B|lbl" },
      { fromNoteId: "n2", rawTarget: "A" },
    ]);
    assert.deepEqual([...map.keys()], ["n1", "n2"]);
    assert.deepEqual([...map.get("n1")!], ["A", "B|lbl"]);
  });
});

describe("renameTransform", () => {
  it("rewrites only the listed raw targets, keeping prefix, path, anchor and label", () => {
    const transform = renameTransform(new Set(["Old Title", "Work:Old Title#h2|label"]), "New Title");
    assert.equal(transform("Old Title"), "New Title");
    assert.equal(transform("Old Title|keep me"), null);
    assert.equal(transform("Work:Old Title#h2|label"), "Work:New Title#h2|label");
    assert.equal(transform("Other"), null);

    const markdown = "# New Title\n\nFrom [[Old Title]] to [[Other]].\n\n`[[Old Title]]`\n";
    assert.equal(
      rewriteWikilinks(markdown, transform),
      "# New Title\n\nFrom [[New Title]] to [[Other]].\n\n`[[Old Title]]`\n",
    );
  });
});

describe("linkVisible", () => {
  const accessible = new Set(["space-own", "space-shared"]);
  it("shows same-space and unresolved targets to any reader of the note", () => {
    assert.equal(linkVisible("space-own", "space-own", accessible), true);
    assert.equal(linkVisible(null, "space-own", accessible), true);
  });
  it("shows cross-space targets only when the reader can see the target space", () => {
    assert.equal(linkVisible("space-shared", "space-own", accessible), true);
    assert.equal(linkVisible("space-private", "space-own", accessible), false);
  });
});
