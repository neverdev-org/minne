import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { clientLabel } from "@/lib/utils";
import { ClientBadge } from "./ClientBadge";

describe("clientLabel", () => {
  it("names Minne's own provenance Minne", () => {
    expect(clientLabel("system: onboarding")).toBe("Minne");
    expect(clientLabel("system: move")).toBe("Minne");
    expect(clientLabel("web")).toBe("Web");
    expect(clientLabel("some-pat")).toBe("some-pat");
  });
});

describe("ClientBadge", () => {
  it("shows Minne with its own icon and keeps the raw id on hover", () => {
    const system = renderToStaticMarkup(<ClientBadge client="system: onboarding" />);
    expect(system).toContain(">Minne</span>");
    expect(system).toContain('title="system: onboarding"');
    expect(system).toContain("lucide-book-marked");
    expect(system).not.toContain("lucide-bot");

    const other = renderToStaticMarkup(<ClientBadge client="some-pat" />);
    expect(other).toContain("lucide-bot");
  });
});
