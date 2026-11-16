import { describe, expect, it } from "vitest";
import { remarkWikilinks, WIKILINK_HREF_PREFIX } from "./remarkWikilinks";

interface Node {
  type: string;
  value?: string;
  url?: string;
  children?: Node[];
}

function run(text: string): Node[] {
  const tree: Node = { type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: text }] }] };
  remarkWikilinks()(tree);
  return tree.children?.[0]?.children ?? [];
}

describe("remarkWikilinks", () => {
  it("turns [[A|b]] into a wikilink: link with the encoded raw text and label b", () => {
    const nodes = run("see [[A|b]] here");
    expect(nodes).toEqual([
      { type: "text", value: "see " },
      {
        type: "link",
        url: `${WIKILINK_HREF_PREFIX}${encodeURIComponent("A|b")}`,
        children: [{ type: "text", value: "b" }],
      },
      { type: "text", value: " here" },
    ]);
    expect(nodes[1]?.url).toBe("wikilink:A%7Cb");
  });

  it("leaves text inside existing links alone", () => {
    const tree: Node = {
      type: "root",
      children: [{ type: "link", url: "https://x.example", children: [{ type: "text", value: "[[A]]" }] }],
    };
    remarkWikilinks()(tree);
    expect(tree.children?.[0]?.children).toEqual([{ type: "text", value: "[[A]]" }]);
  });
});
