# Implementation notes and next steps

Things that are true of the code but not derivable from the architecture page or the design
review. Read this before the next piece of work; the "Proper login" section is the plan for it.

## Auth as it stands (dev mode)

- `AUTH_MODE=dev`: `JwtAuthGuard` order is `@Public()` → `Bearer mn_…` token → cookie JWT → dev
  auto-login (creates/loads user `dev`, sets the `access_token` cookie: HttpOnly, SameSite=Lax,
  Secure in production). Routes marked `@NoAutoLogin()` skip the last step; the MCP controller
  uses it so `/api/mcp` still answers 401 + `WWW-Authenticate` and clients discover OAuth.
- `@SessionAuthOnly()` routes (tokens, consent) ignore bearer tokens. In dev mode they then fall
  through to auto-login, so `GET /api/tokens` with a PAT returns 200 there; in a real auth mode it
  is 401 as intended.
- `OAuthProvider.authorize` resolves the cookie session; without one it redirects to
  `FRONTEND_BASE_URL/login?returnTo=<authorize url>`. In dev mode it falls back to the dev user.
  **The frontend's sign-in route is `/signin`** (`App.tsx`), so `/login` must be added or the
  redirect changed when real login lands.
- `req.user` is `AuthUser` (`packages/api/src/auth/auth-user.ts`): `clientId`/`clientName` are the
  write provenance. PAT → `pat:<token id>` + token name; OAuth token → client id/name; cookie → `web`.
- `AUTH_MODE=github` is accepted by config validation but has no routes.
- `users` already has `auth_provider`, `provider_id`, `is_admin`; the default space is created in
  `AuthService` when a user is created, so a new provider only needs to call the same path.

## Proper login (plan)

1. **GitHub**: port from `../agent/packages/api/src/auth/` — `github.strategy.ts`,
   `github-auth.guard.ts`, the `/auth/github` + `/auth/github/callback` handlers in
   `auth.controller.ts`, and `oauth-state.util.ts` (signed state cookie, session binding, safe
   `returnTo` redirect). Invite gating (`invite.model.ts`, `invite.service.ts`) is worth porting
   too: multi-tenant with open signup is not what we want. First user → `is_admin`.
2. **Matrix / generic OIDC**: `../njus-nest/src/auth/oidc/oidc.service.ts` is the pattern
   (`openid-client` v6, ESM-only, loaded with dynamic `import()`; `discovery` +
   `buildAuthorizationUrl`). Matrix Authentication Service is an OIDC provider, so one
   `AUTH_MODE=oidc` with `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` covers Matrix
   and most else; set `auth_provider` to the issuer host.
3. **Flow through the MCP consent page**: login must preserve `returnTo` across the provider
   round trip (the agent repo's state util does this), so `/authorize` → login → back to
   `/authorize` → consent works for claude.ai and Claude Code OAuth.
4. **URL plumbing** (from the agent repo's hard-won list): `API_BASE_URL`, `FRONTEND_BASE_URL` and
   the provider's callback URL must name the same host; cookies are per host, not per port. On
   this Coder workspace the GitHub callback would have to come back through the port-forward
   proxy, so share port 4300 publicly in Coder (or use a tailnet host) before testing.
5. Frontend: `pages/SignIn.tsx` has a disabled GitHub button; add `/login` (or rename), show
   providers from `GET /api/auth/me` (`authMode`) or a new `GET /api/auth/providers`.
6. Sharing between users (space_members with `editor`/`viewer` roles) is modelled and enforced in
   `SpacesService`, but there is no UI or API to invite a member yet.

## API details worth knowing

- Versions: `note_versions.base_version` was added. Consecutive writes from the same thread within
  10 minutes merge into one row; the base text is rebuilt by reverse-applying the stored diff.
- Chunk re-index keeps rows whose text is unchanged, so their embeddings survive patches.
- Embeddings: `chunk_embeddings` is keyed by (chunk, model). `EMBED_DIMENSIONS` is a hint; the
  column is retyped (index dropped and rebuilt, rows of other sizes deleted) on boot and again if
  the model's first vector has a different size. The `dimensions` request parameter is only sent
  to `text-embedding-3*` models.
- `.env` loading in `main.ts` fills variables that are missing **or empty** in the process
  environment. Hosted workspaces often export `OPENAI_API_KEY=""`, and plain dotenv would have
  treated that as set.
- JSON body limit is 5 MB. `SearchHit` carries `writtenBy`. `read_note` records a `read` thread
  action only when the caller passes `thread`. Web edits are threaded too (client `web`).
- MCP SDK validates tool input before our handler, so a malformed argument comes back as the
  SDK's plain `isError` text without `structuredContent`. OAuth-issued tokens last 30 days, no
  refresh tokens.
- Threads list/detail return `notes[].actions[]`; the frontend flattens that into the timeline.

## Frontend details

- `src/lib/blocks.ts` mirrors the core block types instead of importing from `@minne/core`
  (core landed after the frontend was written). Switch to `import type` from core when touching it.
- `VITE_MOCK=1 npm run dev -w @minne/web` serves an in-memory API (`src/api/mock.ts`).
- `columns` children are dealt into columns by order. Wikilinks render as text and are listed
  under "Links to"; they are not inline links yet. No file store, so external images are chips.
- Versions endpoint has a hook but no page.

## Tooling on this workspace

- `scripts/dev.sh start|stop|status|logs` (session-per-service; stop kills the whole tree).
- Screenshots: Playwright's Chromium is unpacked at
  `~/.cache/ms-playwright/chromium-1194/chrome-linux/chrome` (the `playwright install` download
  stalled; it was fetched by hand). Install `playwright@1.56.1` in a scratch dir and launch with
  `executablePath` and `--no-sandbox`.
- After `npm install`, npm 11 may hold back install scripts: `npm install-scripts approve esbuild`.
- The local database's embedding column is currently `vector(1024)` from a retype test; it will
  adapt itself on the first real embedding.
