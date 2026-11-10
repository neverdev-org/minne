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

## Error tracking (optional)

Minne can report unhandled server faults and failed requests — including errors inside MCP
tool handlers (`create_note`, `search`, `patch_note`, …) — through the Sentry SDK, which also
works with any Sentry-compatible backend such as [GlitchTip](https://glitchtip.com). It is **off by
default**: with no `SENTRY_DSN` set the SDK is never initialised, nothing is sent, and there is no
overhead — so a fresh open-source install never reports to anyone else's instance.

To turn it on, set `SENTRY_DSN` for the server and `SENTRY_WEB_DSN` for the browser (the same DSN,
or a second project), plus optionally `SENTRY_ENVIRONMENT` and `SENTRY_RELEASE`, wherever the API gets
its environment. Both are runtime settings: the API hands the web app its DSN through
`GET /api/config` when the page loads, so nothing is baked into the image and the published image
reports nowhere until you point it somewhere **you** control.

**What is sent:** the error type and stack, the request method and route, a request id, the space /
note / thread ids an MCP call was given, and the user id. **Note bodies, markdown, search queries and
other content are never sent** — request bodies, cookies, auth headers and long strings are scrubbed
before anything leaves the process, and personal data (`sendDefaultPii`) is off. Events are tagged
with the release (the image tag / git SHA), so regressions are traceable.

Verify it in dev (this route is not registered in production):

```bash
curl 'http://localhost:4301/api/_debug/error'            # a 500 → reported when a DSN is set
curl 'http://localhost:4301/api/_debug/error?type=http'  # a 404 → not reported (expected client error)
```

To turn it off, clear `SENTRY_DSN` and `SENTRY_WEB_DSN` and restart.

## Build, publish, deploy

See `docs/deploy.md`: `./docker.sh build` for a local image, a GitHub release to publish it to your
registry, and `just deploy <tag> ../minne-prod prod` to roll it out behind Caddy.
