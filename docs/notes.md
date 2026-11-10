# Implementation notes and next steps

Things that are true of the code but not derivable from the architecture page or the design
review. Read this before the next piece of work; the "Proper login" section is the plan for it.

## Auth as it stands

- `AUTH_PROVIDERS` is a comma list of `dev`, `github`, `oidc` (the old `AUTH_MODE` name still
  works). `JwtAuthGuard` order is `@Public()` → `Bearer mn_…` token → cookie JWT → with `dev`
  enabled, auto-login of user `dev` (sets the `access_token` cookie: HttpOnly, SameSite=Lax,
  Secure in production). Routes marked `@NoAutoLogin()` skip the last step; the MCP controller
  uses it so `/api/mcp` still answers 401 + `WWW-Authenticate` and clients discover OAuth.
- `@SessionAuthOnly()` routes (tokens, consent, identities) ignore bearer tokens. With `dev`
  enabled they then fall through to auto-login, so `GET /api/tokens` with a PAT returns 200
  there; without `dev` it is 401 as intended.
- **External login** (`packages/api/src/auth/`): `GET /api/auth/providers` lists what is enabled;
  `GET /api/auth/:provider/start?returnTo=` sets a signed, 10-minute state cookie
  (`oauth-state.ts`: HMAC with the JWT secret, PKCE verifier + nonce for OIDC) and redirects;
  `GET /api/auth/:provider/callback` checks the state, exchanges the code and signs in. Failures
  bounce to `/login?error=<code>` (`not_allowed`, `invalid_state`, `provider_error`,
  `access_denied`, …) and `SignIn.tsx` explains them. The provider callback URL is always
  `${API_BASE_URL}/api/auth/<provider>/callback`.
- GitHub is plain fetch (`providers/github.provider.ts`, scopes `read:user user:email`); OIDC is
  `openid-client` v6 via dynamic `import()` (`providers/oidc.provider.ts`, code + PKCE + nonce,
  discovery cached, retried if it failed). An `http://` issuer is only accepted outside production.
- **Who may sign up**: `ALLOWED_USERS` (`allowlist.ts`), `provider:value` matched against id,
  login and email, `provider:*` or `*` for everyone — or anyone holding a valid invite. People
  *named* on `ALLOWED_USERS` (not wildcards) get `is_admin` stored on sign-in, so the env var only
  bootstraps admins; the first non-dev account created via `ALLOWED_USERS` also becomes admin.
  Existing users always sign in unless disabled.
- **Invites** (`invites/`): an admin creates one in Settings → Invites (note, optional email lock,
  expiry default 7 days, max uses default 1). Only `sha256(token)` is stored; the 256-bit token is
  shown once as `/invite/<token>`. That page calls the public, per-IP rate-limited
  `GET /api/invites/lookup/:token` and starts the normal login with `?invite=<token>`; the token
  rides in the signed state cookie and `signInWithIdentity` redeems it (row lock, `uses+1`,
  `invite_uses` row) only when the identity is new and not already on `ALLOWED_USERS`. Rejections
  go back to the invite page as `?error=invite_<expired|used|revoked|email_mismatch|invalid>`.
  `invites.space_id/role` are reserved for inviting into a shared space (unused).
- **Disabling users**: Settings → Users (`/api/users`, admins only). `users.disabled_at` blocks
  sign-in (`account_disabled`), kills cookie sessions (the JWT strategy checks it per request), and
  revokes all the user's `api_tokens` (PATs and OAuth grants) plus unredeemed authorization codes.
  Re-enabling does not restore tokens. Admins cannot disable themselves.
- **Identities**: logins live in `user_identities` (provider, issuer, provider_id, unique). A
  signed-in user links another provider from Settings → Account (`/start?link=1`; the callback
  checks the session is still the one that started the link). `users.auth_provider/provider_id`
  only record how the account was created. The last identity cannot be removed (409) except on
  the dev user. There is no automatic linking by email: GitHub emails can be private, and a
  mismatch would be an account takeover.
- `OAuthProvider.authorize` resolves the cookie session; without one it redirects to
  `FRONTEND_BASE_URL/login?returnTo=<authorize url>`, which is the sign-in page, so the MCP
  consent flow works through a real login. `returnTo` is validated in `resolveReturnTo`
  (same-site path or own-origin absolute URL; everything else lands on `/`).
- `req.user` is `AuthUser` (`packages/api/src/auth/auth-user.ts`): `clientId`/`clientName` are the
  write provenance. PAT → `pat:<token id>` + token name; OAuth token → client id/name; cookie → `web`.
- Local OIDC testing: `OIDC_ISSUER_URL=${FRONTEND_BASE_URL}/dex` makes `scripts/dev.sh start`
  render `deploy/dev/dex.template.yml` and start Dex (compose profile `oidc`); Vite proxies `/dex`
  so the issuer is same-origin, which is what makes it work through a port forward. Users
  `jon@example.org` (allowed with `ALLOWED_USERS=oidc:jon@example.org`; Dex sends no
  `preferred_username`) and `eve@example.org` (not), password `password`. Matrix Authentication
  Service gives `preferred_username` = localpart, so there `oidc:<localpart>` works too. MAS's
  policy engine rejects an authorization request carrying any scope beyond `openid` and
  `email` with its "Request denied" page, hence the `OIDC_SCOPES` default of `openid email`;
  `profile` is only for other issuers. The API
  logs the claim names it received at debug level.
- `users.is_admin` gates `/api/invites` and `/api/users` (`AuthService.assertAdmin`).

## Next steps

1. Sharing between users (space_members with `editor`/`viewer` roles) is modelled and enforced in
   `SpacesService`, but there is no UI or API to invite a member yet.
2. Invite straight into a shared space with a role, using the reserved `invites.space_id/role`.
3. **URL plumbing** when testing a real provider from this workspace: `API_BASE_URL`,
   `FRONTEND_BASE_URL` and the provider's callback URL must name the same host; cookies are per
   host, not per port. Expose port 4300 under one hostname (a port-forward or a tailnet host) and put that
   URL in both variables.

## API details worth knowing

- Migrations run inside a transaction each (Postgres DDL is transactional), so a failed or
  killed run leaves nothing half-applied and simply reruns. sequelize-cli itself does not do
  this; every statement in a migration must pass `{ transaction }`.
- Versions: `note_versions.base_version` was added. Consecutive writes from the same thread within
  10 minutes merge into one row; the base text is rebuilt by reverse-applying the stored diff.
- Chunk re-index keeps rows whose text is unchanged, so their embeddings survive patches.
- Embeddings: `chunk_embeddings` is keyed by (chunk, model). `EMBED_DIMENSIONS` is a hint; the
  column is retyped (index dropped and rebuilt, rows of other sizes deleted) on boot and again if
  the model's first vector has a different size. The `dimensions` request parameter is only sent
  to `text-embedding-3*` models. HNSW on `vector` stops at 2000 dimensions, so from 2001 to
  4000 the index is an expression index over `halfvec` and the search `ORDER BY` uses the same
  cast (`embeddings/vector-index.ts`; the create-table migration mirrors it); above 4000 there
  is no index. 2560-dim models (Qwen3-Embedding-4B) hit this on the first production deploy.
- `.env` loading in `main.ts` fills variables that are missing **or empty** in the process
  environment. Hosted workspaces often export `OPENAI_API_KEY=""`, and plain dotenv would have
  treated that as set.
- JSON body limit is 5 MB. `SearchHit` carries `writtenBy`. `read_note` records a `read` thread
  action only when the caller passes `thread`. Web edits are threaded too (client `web`).
- MCP SDK validates tool input before our handler, so a malformed argument comes back as the
  SDK's plain `isError` text without `structuredContent`. OAuth-issued tokens last 30 days, no
  refresh tokens.
- Threads list/detail return `notes[].actions[]`; the frontend flattens that into the timeline.
- MCP is stateless (fresh server per request) but still issues an `Mcp-Session-Id` at `initialize`
  (`mcp/mcp-session.ts`); its hash is `threads.session_key`, the key for implicit grouping. The SDK's
  stateless transport ignores the header, so an unknown id is just a new conversation.
- The MCP `instructions` (`mcp/instructions.ts`) and the writing-guide resource
  (`mcp/writing-guide.ts`) are hand-written copy that costs tokens in *every* chat with the
  connector on. The snapshot test in `instructions.test.ts` (plus a word-budget test) must be
  updated on purpose, never as a side effect of a refactor.

## Frontend details

- `src/lib/blocks.ts` re-exports the block types from `@minne/core`; the renderer's prop
  interfaces stay local. The web also *runs* core: `components/MarkdownEditor.tsx` (new-note and
  edit pages) parses the text in the browser after `assignIds`, so the Preview tab and its error
  list match what the server will store. Its Insert menu drops the templates from
  `lib/componentTemplates.ts` at the cursor; keep them in step with the guide in core.
- `VITE_MOCK=1 npm run dev -w @minne/web` serves an in-memory API (`src/api/mock.ts`).
- `columns` children are dealt into columns by order. No file store, so external images are chips.
- Wikilinks: `note_links` is fully derived (rebuilt from Markdown on every write of the source
  note), which is why the 2026-11-04 migration just recreates the table instead of converting rows.
  That would leave an existing deployment without rows, so `NotesService.onApplicationBootstrap`
  starts a background backfill: notes whose Markdown contains `[[` and that have no rows yet, most
  recently changed first, in batches of 50, each re-synced in its own short transaction as the note's
  `updated_by` user (own space only when that is null), per-note errors logged and never fatal. A
  no-op once every note has rows; no new index — the candidate query is a one-time sequential scan
  and the per-link lookups use `notes (space_id, lower(title))` and `note_links (to_note_id)`.
  Renaming a note and moving one across spaces rewrite *other* notes' Markdown inside the same
  transaction, each as a normal versioned write with client `system: rename` / `system: move`
  (no thread, no user credit on the version row); a renamed note's own self-links are rewritten in
  its own write, so it bumps one version and the caller's next patch is not stale. The web resolves
  inline links through the note's `links` array (a remark plugin in `lib/remarkWikilinks.ts` turns
  `[[…]]` into `wikilink:` hrefs — percent-encoded, since hast would otherwise encode the spaces,
  `#` and `|` and the lookup by raw text would miss); cross-space targets are resolved server-side
  only for readers who can see the target space, and arrive as `visible: false` plain text. A space
  whose name contains `:`, `#` or `|` cannot be used as a link prefix: `[[Space name:Title]]` reads
  the prefix up to the first `:` and stops at the first `#` or `|` (a `/` in the name is fine — the
  prefix is cut before the title path starts).
- Versions endpoint has a hook but no page.

## Tooling on this workspace

- `scripts/dev.sh start|stop|status|logs` (session-per-service; stop kills the whole tree).
- Screenshots / browser tests: Playwright's Chromium is unpacked at
  `~/.cache/ms-playwright/chromium-1194/chrome-linux/chrome` (`playwright install` hangs while
  unpacking; `curl` the zip from `cdn.playwright.dev/builds/chromium/1194/chromium-linux.zip` and
  `unzip` it there). Its shared libraries are in `APT_PACKAGES` in `~/setup.sh`. Install
  `playwright@1.56.1` in a scratch dir and launch with `executablePath` and `--no-sandbox`.
- After `npm install`, npm 11 may hold back install scripts: `npm install-scripts approve esbuild`.
- The local database's embedding column is currently `vector(1024)` from a retype test; it will
  adapt itself on the first real embedding.
