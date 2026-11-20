import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "@/lib/toast";
import { PageHeader } from "./States";
import { WRITING_PREFERENCES_HINT, WRITING_PREFERENCES_MAX, WritingPreferencesField } from "./WritingPreferencesField";

describe("WritingPreferencesField", () => {
  it("shows the label, current text, counter and the who-can-change-it hint", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <WritingPreferencesField
          label="How I want my notes written and kept"
          value="Write in Swedish."
          save={async () => undefined}
          saving={false}
        />
      </ToastProvider>,
    );
    expect(html).toContain("How I want my notes written and kept");
    expect(html).toContain("Write in Swedish.");
    expect(html).toContain(`17/${WRITING_PREFERENCES_MAX}`);
    expect(html).toContain(WRITING_PREFERENCES_HINT.replace("'", "&#x27;"));
    expect(html).toContain("Decisions always as a decision block");
  });
});

describe("PageHeader titleAction", () => {
  it("renders the action next to, not inside, the heading", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Work" titleAction={<button type="button" aria-label="Space settings" />} actions="New" />,
    );
    expect(html).toMatch(/<h1[^>]*>Work<\/h1><button[^>]*aria-label="Space settings"/);
  });
});
