# Minne

**One memory every chat can write to.** Minne is a self-hosted MCP server for notes that look good.
Models — Claude, Claude Code, later ChatGPT — write Markdown through a small set of component blocks
(callouts, decisions, timelines, checklists, charts and more), Minne renders them with one consistent
design, and every conversation leaves a *thread* you can find again. It is multi-tenant from the start
(you own your spaces) but happiest as a personal tool: your notes, your database, your machine.

![A note in Minne](docs/images/screenshot.png)

## Why

Useful things come out of AI chats: a decision and the reasons behind it, a plan, the fix for that one
bug. Then the chat scrolls away, and a week later you can't find it, or you solve the same problem
again in another client that never saw the first conversation.

Minne gives all your chats one place to write things down. The model saves the outcome as a note, you
can read it like a proper document, and the next chat, in any client, can search it. The notes are
plain Markdown in a database you run.

## What you get

- **Components that render, not just text.** A decision is a decision block, a checklist ticks, a
  timeline lays out — the same design every time, whichever model wrote it.
- **Threads.** Every conversation the model has with your notes is captured as a thread you can revisit
  and search, without filing anything by hand.
- **Wikilinks.** `[[Another note]]` links pages together; Minne resolves them, keeps them in sync when
  you rename or move, and shows backlinks.
- **MCP for Claude and Claude Code.** Connect over a personal token or full OAuth, and the model reads
  a component guide so it writes good notes on the first try.
- **Real login.** Sign in with GitHub or any OpenID Connect provider (Matrix Authentication Service is
  the one it is tuned for). Invite links let you add people.
- **Search that remembers.** Full-text plus optional semantic search over your notes.

## Run it

### Try it in a minute

All you need is Docker. This runs the published image and Postgres on your own machine:

```bash
mkdir minne && cd minne
curl -O https://raw.githubusercontent.com/neverdev-org/minne/main/deploy/compose.quickstart.yml
echo "JWT_SECRET=$(openssl rand -hex 32)" > .env
docker compose -f compose.quickstart.yml up -d
```

Open **http://localhost:4302**. You are signed in as admin straight away, with a *Start here* note
waiting, and can [connect Claude Code](#connect-claude-and-claude-code) with a personal token. There is
no login, so it only listens on localhost.

For a real instance, use the image `ghcr.io/neverdev-org/minne` (`stable`, or a release tag) with the
[settings below](#required-settings) and an HTTPS reverse proxy; [`docs/deploy.md`](docs/deploy.md)
has the details.

### Run the image you build locally

`compose.yml` is an environment-neutral stack (api, Postgres + pgvector). The tracked
`compose.override.yml` adds host ports and a local build, so two commands boot the production image
on your machine (the API applies pending migrations before it starts listening):

```bash
cp .env.example .env        # then edit it — see below
docker compose up -d --build api
```

Open **http://localhost:4302** (the dev override builds the image and maps the API, which serves the
web app too, to `4302`; Postgres is on `5433`). Stop it with `docker compose stop api`.

The image runs with `NODE_ENV=production`, so it holds you to the production rules even locally. In
your `.env`, set both `API_BASE_URL` and `FRONTEND_BASE_URL` to `http://localhost:4302`, and pick one:

- **A quick look, no login setup:** keep `AUTH_PROVIDERS=dev` and add `ALLOW_INSECURE_DEV_LOGIN=true`.
  Anyone who reaches the port is signed in as admin, so this is for your own machine only; the API
  refuses `dev` in production without that opt-in.
- **A real sign-in:** `AUTH_PROVIDERS=github` with a GitHub OAuth app (callback
  `http://localhost:4302/api/auth/github/callback`) and `ALLOWED_USERS=github:<your-login>`. The
  first person to sign in becomes the admin.

A built container has no `.env` baked in; compose loads your root `.env` at runtime. To run it like a
real deployment, front it with an HTTPS reverse proxy and point both base URLs at that public
`https://` origin: the web app and personal tokens work over plain `http` locally, but MCP clients
that sign in with OAuth need `https`.

### Required settings

Copy `.env.example` to `.env` and fill in at least:

| Setting | What it is |
|---|---|
| `DATABASE_URL` | Postgres connection string (compose sets it for the local image run). |
| `JWT_SECRET` | Long random string signing sessions; rotating it signs everyone out. |
| `API_BASE_URL` / `FRONTEND_BASE_URL` | The public origin users and MCP clients reach. OAuth metadata and the MCP resource URL derive from it; OAuth clients need it to be `https://` in production. |
| `AUTH_PROVIDERS` | Comma list of `github`, `oidc` (and `dev`, local only). A real deployment sets `github`, `oidc`, or both. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | A GitHub OAuth app whose callback is `<API_BASE_URL>/api/auth/github/callback`. |
| `ALLOWED_USERS` | Who may create an account, e.g. `github:<your-login>` (or `*` for anyone). The first sign-in becomes admin. |
| `TRUST_PROXY` | Set to `1` behind one reverse proxy (Caddy); `0` if the container is exposed directly. |

`AUTH_PROVIDERS=github` with `ALLOWED_USERS=github:<you>` is the shortest path to a usable instance:
create a GitHub OAuth app, put its id and secret in `.env`, set the callback URL, and your first login
makes you the admin. See [`docs/deploy.md`](docs/deploy.md) for full deployment, and
[`SECURITY.md`](SECURITY.md) for the settings that keep an instance safe (never run `dev` on a
reachable server; run behind HTTPS).

### Optional: semantic search

Point `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `EMBED_MODEL` at any OpenAI-compatible
`/v1/embeddings` endpoint (OpenAI, llama.cpp, Ollama, vLLM, …). Leave the key empty and search stays
full-text only. Vectors are stored per model, so switching `EMBED_MODEL` re-embeds in the background.

### Optional: error tracking

`SENTRY_DSN` (server) and `SENTRY_WEB_DSN` (browser) report unhandled faults and failing MCP tool
calls to any Sentry-compatible backend (GlitchTip works). Off by default — with no DSN nothing is
sent — and note content is never included. See the note in `.env.example`.

## Connect Claude and Claude Code

Both talk to Minne over MCP at `<origin>/api/mcp`. There are two ways to authenticate.

**A personal token** is the quickest — mint one in the web app under **Settings → API tokens** (a
`mn_…` string shown once), then:

```bash
claude mcp add --transport http minne <origin>/api/mcp \
  --header "Authorization: Bearer mn_…"
```

**OAuth** is what claude.ai and clients that support it use. Point the client at `<origin>/api/mcp`;
Minne advertises `/.well-known/oauth-authorization-server` and supports dynamic client registration,
so the client registers itself, sends you through sign-in once, and gets a token scoped to your
account. OAuth tokens last 30 days.

Then run `/setup` (or `/minne:setup`; in other clients ask "help me set up Minne"): the model asks
a few questions, proposes spaces and notes, and creates them once you agree. New accounts also start
with a *Start here* note and an *Example project*.

The component guide every model reads is the MCP resource `minne://guide/components`.

## Build it yourself

From source, on Node 24 or newer:

```bash
npm ci             # install the workspace dependencies
npm run build      # core → api → web
npm run test       # core + api unit tests (node --test) and frontend tests (vitest)
```

`npm run typecheck` and `npm run lint` are there too; run them before a PR (see
[`CONTRIBUTING.md`](CONTRIBUTING.md)). To run this build, start Postgres (`docker compose up -d db`),
`npm run db:migrate -w @minne/api`, then `npm run start:dev -w @minne/api` and
`npm run dev -w @minne/web`.

## How the code is laid out

- `packages/core` — domain core: parse, validate, assign block ids, patch, chunk (shared TypeScript, no I/O)
- `packages/api` — NestJS API and MCP endpoint (`POST /api/mcp`) with a built-in OAuth 2.1 server
- `frontend` — Vite + React web app: the renderer, spaces and nested pages, threads timeline, search

The full architecture, data model and contracts are in [`docs/architecture.md`](docs/architecture.md).

## Develop

On Linux, `scripts/dev.sh` brings up the whole stack — Postgres, the API on `:4301` in watch mode, and
Vite on `:4300` — and keeps each in its own process tree so `stop` cleans up cleanly:

```bash
cp .env.example .env          # AUTH_PROVIDERS=dev signs a fixed admin user in, no login page
scripts/dev.sh                # start (Postgres + migrations + api + web)
scripts/dev.sh logs           # tail the logs
scripts/dev.sh stop
```

`scripts/dev.sh` relies on `setsid`, so on **macOS** run the pieces directly instead:

```bash
docker compose up -d db
npm run db:migrate -w @minne/api
npm run start:dev -w @minne/api         # API on :4301
npm run start:dev:frontend              # Vite on :4300, proxies the API
```

For sign-in work, `AUTH_PROVIDERS=dev` skips the login page entirely (local only — production refuses
to start with `dev`). To exercise real OIDC locally, set `OIDC_ISSUER_URL=${FRONTEND_BASE_URL}/dex` in
`.env`; `scripts/dev.sh` then renders Dex's config and starts it through the `oidc` compose profile.
See `docs/notes.md` for the Dex test users and settings.

## Status and roadmap

Minne is pre-1.0 and used daily, but some things you might expect are deliberately not built yet:

- **No file store**, so images are not hosted — external images render as links, not embedded pictures.
- **No versions page yet.** Note history is recorded and served by the API, but there is no UI for it.
- **No space sharing.** Members and roles are modelled and enforced in the API, but there is no way to
  invite another person into a space yet.
- **No ChatGPT connector.** ChatGPT's connector needs the published image and hosted OAuth; it is a
  later milestone.
- **No OAuth token refresh.** MCP OAuth tokens last 30 days and are re-authorized by hand, not renewed.

## How Minne is built

Most of this code is written by AI models (Claude and others), working from plans and reviews
written by a person. Every change goes through the same gate: the human sets the direction, an agent
implements it on a branch, a second pass reviews it against the plan, boots it and exercises it, CI
runs the suites, and a person reads and merges the pull request. Design decisions, what gets built
and what is left out are human decisions; the history in `git log` shows who wrote what.

Contributions written with AI help are welcome under the same bar as any other: tests, a clear
description, and a human who has read the diff and stands behind it.

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — stack, content model, data model, REST and MCP contracts
- [`docs/deploy.md`](docs/deploy.md) — build the image, run with compose, deployment examples
- [`docs/notes.md`](docs/notes.md) — implementation notes and next steps
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — dev setup, lint/format/test, pull requests
- [`SECURITY.md`](SECURITY.md) — how to report a vulnerability and what a deployment must get right

## License and credits

Minne is licensed under the [MIT License](LICENSE). It stands on
[shadcn/ui](https://ui.shadcn.com) and [lucide](https://lucide.dev) for the interface, and the
[Model Context Protocol SDK](https://modelcontextprotocol.io) for the MCP server. Found a security
problem? See [SECURITY.md](SECURITY.md).
