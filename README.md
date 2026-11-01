# Minne

One memory every chat can write to. A self-hosted MCP server for notes that look good: models
(Claude, Claude Code, later ChatGPT) write Markdown with a small set of component blocks, Minne renders
them with a consistent design, and every conversation leaves a *thread* you can find again.

- `packages/core` — domain core: parse, validate, assign block ids, patch, chunk (shared TypeScript, no I/O)
- `packages/api` — NestJS API, MCP endpoint (`POST /api/mcp`), built-in OAuth 2.1 server with dynamic client registration
- `frontend` — Vite + React web app: renderer, spaces and nested pages, threads timeline, search, sharing

See `CLAUDE.md` for the architecture and contracts.

## Run locally

```bash
cp .env.example .env            # fill in OPENAI_API_KEY for embeddings (optional; search still works with full text)
npm install
scripts/dev.sh                  # Postgres via docker compose, migrations, API on :4301, web on :4300
scripts/dev.sh logs
```

Open http://localhost:4300. In `AUTH_MODE=dev` a fixed `dev` user is signed in automatically.

## Connect an MCP client

- **Claude Code** with a personal token (Settings → API tokens in the web app):
  `claude mcp add --transport http minne <origin>/api/mcp --header "Authorization: Bearer mn_…"`
- **Claude Code / claude.ai connector with OAuth**: point the client at `<origin>/api/mcp`; the server
  advertises `/.well-known/oauth-authorization-server` and supports dynamic client registration.

The component guide every model reads is the MCP resource `minne://guide/components`.

## Build, publish, deploy

See `docs/deploy.md`: `./docker.sh build` for a local image, a GitHub release to publish it to your
registry, and `just deploy <tag> ../minne-prod prod` to roll it out behind Caddy.
