# Minne — project context

Self-hosted MCP server for notes that look good. Models (Claude, Claude Code, later ChatGPT) write
Markdown with a small set of component blocks; Minne renders them with a consistent design; every
conversation leaves a *thread* you can find again. Multi-tenant from day one (users own spaces),
personal tool first, maybe open source later.

**The architecture, contracts and data model live in `docs/architecture.md`** — read it before
touching content parsing, the data model, the REST API or the MCP tools. It is the human-facing
reference and the source of truth for every interface. Keep the two files accurate together: when a
contract changes, change it there (this file does not restate contracts, so nothing here drifts).

Pointers: user-facing intro in `README.md`, contributor workflow in `CONTRIBUTING.md`,
build/publish/deploy in `docs/deploy.md`, implementation notes and next steps in `docs/notes.md`,
the original design and review in `docs/minne-arch.md` and `docs/minne-design-review.md`.

## Conventions (agent-facing)

- Keep the design review's fixes: images only from Minne's own file store (none yet, so external images render
  as links), external links as plain links with the URL visible on hover/title, `decision.chosen` matches option id.
- Web app v1 is a renderer: read, search, timeline, tick checklist boxes (`toggle_check` op), plus a raw
  Markdown editor with version check as the escape hatch. No block-level WYSIWYG.
- Don't add attribution lines to commits. No commits/pushes unless asked. One commit per change, short messages.
- Batch several small fixes/edits into one pass instead of one round-trip each.
- Tests: `node --test` with `tsx` in core and api, vitest in `frontend` (node environment, `renderToStaticMarkup`,
  no jsdom); `npm test` at the root runs all three. Keep them fast and dependency-free (no DB in unit tests).
- Style: Biome (`biome.jsonc`) formats and lints TS/JS/JSON/CSS (Markdown is excluded); `.editorconfig` covers
  the rest. `npm run format` rewrites files, `npm run lint` checks (`biome check .`; CI runs `biome ci .`).
  Disable a rule only with a `biome-ignore` comment that says why.
- Before a PR: `npm run build`, `npm run typecheck` (needs core built), `npm run lint`, `npm test`.
- Sub-agents: do not run `npm install` at the root concurrently; add a dependency with `npm install -w <pkg> <dep>` only when needed.
