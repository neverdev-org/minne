import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Onboarding notes, stored as Markdown in `templates/onboarding/` at the repo root (validated by
 * core's guide test). Each entry is a top-level note with optional children, created in order so
 * links between them resolve as the later notes appear.
 */
export interface OnboardingTemplate {
  file: string;
  children?: OnboardingTemplate[];
}

export const ONBOARDING_TEMPLATES: OnboardingTemplate[] = [
  { file: "start-here.md" },
  {
    file: "example-project/example-project.md",
    children: [
      { file: "example-project/overview.md" },
      { file: "example-project/decisions.md" },
      { file: "example-project/parked.md" },
    ],
  },
];

/** Walk up from this file (src/ in tests, dist/ when built, /app/packages/api/dist in the image). */
export function findTemplatesDir(start: string = __dirname): string | null {
  let dir = start;
  for (;;) {
    const candidate = join(dir, "templates", "onboarding");
    if (existsSync(join(candidate, "start-here.md"))) return candidate;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export function readTemplate(dir: string, file: string): string {
  return readFileSync(join(dir, file), "utf8");
}
