# Contributing

Thanks for taking an interest. Minne is a personal tool that grew into something shareable, and pull
requests are welcome. This page covers how to get set up, how to run the checks, and what a good
pull request looks like here.

## Before you start

The **architecture, data model and every interface** live in
[`docs/architecture.md`](docs/architecture.md) — read it before touching content parsing, the data
model, the REST API or the MCP tools. [`docs/notes.md`](docs/notes.md) holds implementation details
and current next steps that the architecture page does not. The original design and its review are in
`docs/minne-arch.md` and `docs/minne-design-review.md`.

## Development setup

You need [Node 24 or newer](https://nodejs.org) and Docker (for Postgres).

```bash
git clone <your-fork> minne && cd minne
npm ci                         # install all workspace dependencies
cp .env.example .env           # AUTH_PROVIDERS=dev signs a fixed admin user in, no login page
scripts/dev.sh                 # Linux: Postgres + migrations + API :4301 + Vite :4300
```

Open http://localhost:4300. On **macOS**, `scripts/dev.sh` needs `setsid` (Linux-only), so start the
pieces directly instead:

```bash
docker compose up -d db
npm run db:migrate -w @minne/api
npm run start:dev -w @minne/api         # API on :4301
npm run start:dev:frontend              # Vite on :4300, proxies the API
```

The three workspaces are `@minne/core` (pure domain logic, no I/O), `@minne/api` (NestJS + MCP) and
`@minne/web` (Vite + React). The web app never parses Markdown itself — it renders the shape the
server produces, which `@minne/core` also defines.

## Checks

Run these before opening a pull request; CI runs the same set on every PR:

```bash
npm run build        # core → api → web (typecheck needs core built first)
npm run typecheck    # TypeScript across all three workspaces
npm run lint         # Biome check (biome check .)
npm run format       # let Biome rewrite files it would flag
npm test             # core + api (node --test via tsx) and frontend (vitest)
```

- **Tests stay fast and dependency-free.** Core and API use `node --test` with `tsx`; the frontend
  uses vitest in a node environment (`renderToStaticMarkup`, no jsdom). No database in unit tests.
- **Style is Biome** (`biome.jsonc`), covering TS/JS/JSON/CSS (Markdown is excluded); `.editorconfig`
  covers the rest. If you genuinely need to silence a rule, add a `biome-ignore` comment that says why.
- CI also builds the container image; you do not have to do that locally, but `./docker.sh build` does
  if you want to check it.

## Commit and pull-request conventions

- **One commit per change** with a short, imperative message. Do not add attribution or co-author lines.
- AI-assisted changes are welcome, and most of this repository was written that way. The bar is the
  same: you have read the diff, run it, and can explain it in review.
- Batch several tiny related fixes into one commit rather than one commit per nudge.
- The PR body says *what* and *why*; link any issue it closes. If you deviated from an agreed plan,
  say so in the body.
- Fill in the PR checklist (tests, typecheck, docs). `docs/architecture.md` and `CLAUDE.md` must stay
  accurate together — when a contract changes, update the architecture page in the same PR.
- Update user-facing docs (`README.md`, `docs/`) whenever behaviour they describe changes.

## Install scripts and `allowScripts`

The root `package.json` has an `allowScripts` block:

```json
"allowScripts": {
  "esbuild@0.28.2": true,
  "esbuild@0.21.5": true,
  "@nestjs/core@10.4.22": true
}
```

npm's script-running protection blocks postinstall scripts from dependencies that were not
explicitly trusted. The packages listed above legitimately run an install script (esbuild compiles its
native binary; `@nestjs/core` wires up its CLI), so they are allow-listed by exact `name@version`.
When you add or bump a dependency that needs an install script and `npm ci` blocks it, approve the
specific version here (`npm install-scripts approve <pkg>`) rather than loosening the policy globally,
and mention it in the PR so the reviewer sees why.

## Where things live

| Path | What |
|---|---|
| `packages/core/src/` | parse, schemas, ids, patch, outline, chunk, guide (shared, no I/O) |
| `packages/api/src/` | NestJS: config, database (models + migrations), auth, oauth, spaces, notes, threads, search, embeddings, shares, mcp |
| `frontend/src/` | pages, components (renderer lives in `components/blocks`), shadcn UI in `components/ui`, api, lib |
| `docs/` | architecture, deploy, notes, the original design and review |
| `compose.yml` + `compose.override.yml` | the stack and its local dev layer |
| `scripts/dev.sh` | the Linux dev launcher |
| `justfile` / `docker.sh` | image build and deployment recipes |

## Maintainers

The files under `.github/workflows/` (CI and release pipelines) are edited by maintainers; you
generally do not need to touch them, and a PR that changes them should say why. Everything else under
`.github/` — issue and pull-request templates, Dependabot config — is fair game.

## Code of conduct

Participation is governed by the [Contributor Covenant](CODE_OF_CONDUCT.md). To report a security
problem, follow [`SECURITY.md`](SECURITY.md) rather than opening a public issue.
