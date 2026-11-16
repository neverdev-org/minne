import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Block } from "@/lib/blocks";
import { BlockRenderer } from "./BlockRenderer";

describe("BlockRenderer", () => {
  it("renders a callout's title and body", () => {
    const blocks: Block[] = [
      {
        type: "component",
        id: "c1",
        name: "callout",
        props: { tone: "warning", title: "Heads up" },
        body: "Claude needs **dynamic** client registration.",
        raw: '```callout id=c1 tone=warning title="Heads up"\nClaude needs **dynamic** client registration.\n```',
      },
    ];
    const html = renderToStaticMarkup(<BlockRenderer blocks={blocks} />);
    expect(html).toContain('data-tone="warning"');
    expect(html).toContain("Heads up");
    expect(html).toContain("<strong>dynamic</strong>");
  });

  it("shows an invalid block's raw fence as code", () => {
    const raw = "```calout id=c2\nmisspelled\n```";
    const blocks: Block[] = [
      {
        type: "component",
        id: "c2",
        name: "calout",
        props: null,
        body: "misspelled",
        raw,
        error: 'unknown component "calout"',
      },
    ];
    const html = renderToStaticMarkup(<BlockRenderer blocks={blocks} />);
    expect(html).toContain("<code>```calout id=c2\nmisspelled\n```</code>");
    expect(html).toContain("invalid component");
  });
});
