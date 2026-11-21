# Architecture

The durable contracts of Minne: the stack, the content model, the data model, and the REST and MCP
interfaces. This is the human-facing reference for how the system fits together. The original design
is in `minne-arch.md` and the review in `minne-design-review.md`; decisions made since those pages
are recorded here and in `notes.md`. Build, publish and deploy live in `deploy.md`.

Self-hosted MCP server for notes that look good. Models (Claude, Claude Code, later ChatGPT) write
Markdown with a small set of component blocks; Minne renders them with a consistent design; every
conversation leaves a *thread* you can find again. Multi-tenant from day one (users own spaces),
personal tool first.

## Stack

| Part | Choice |
|---|---|
| Monorepo | npm workspaces: `packages/core`, `packages/api`, `frontend` |
| Domain core | `@minne/core` — ESM TypeScript, remark + zod. Parse, validate, assign IDs, patch, outline, chunk. No I/O. |
| API + MCP | `@minne/api` — NestJS 10, Sequelize (sequelize-typescript), Postgres 16 + pgvector, `@modelcontextprotocol/sdk` 1.32 (streamable HTTP), built-in OAuth 2.1 + DCR |
| Web | `@minne/web` — Vite + React 18, Tailwind 4, shadcn/ui, react-markdown, Recharts, Mermaid |
| Search | Postgres FTS (`tsvector`) + pgvector cosine, merged with reciprocal rank fusion |
| Embeddings | OpenAI-compatible `/v1/embeddings` (`OPENAI_API_KEY`, `OPENAI_BASE_URL`, `EMBED_MODEL`, default `text-embedding-3-small`, 1536 dims), background in-process queue |
| Auth (web) | `AUTH_PROVIDERS=dev,github,oidc` (any subset): `dev` auto-signs-in a fixed admin user (refused under `NODE_ENV=production` unless `ALLOW_INSECURE_DEV_LOGIN=true`; unset in production = start-up error); `github` and `oidc` (Matrix Authentication Service or any OIDC issuer) are real logins; new accounts need `ALLOWED_USERS` (whose named people are admins) or an invite link. Cookie JWT `access_token`. Several logins can be linked to one user (`user_identities`). |
| Auth (MCP) | `Authorization: Bearer mn_…` API tokens (PAT minted in settings, or OAuth-issued). |
| Dev ports | Vite dev server `4300` (proxies to API), API `4301`, Postgres `5433` (compose) |

Node 24 or newer (`require(esm)` works, so the CJS Nest build can import the ESM core). TypeScript ≥ 5.8 with
`module: nodenext` everywhere outside Vite.

## Layout

```
packages/core/src/      parse.ts, schemas.ts, ids.ts, patch.ts, outline.ts, chunk.ts, guide.ts, index.ts
packages/api/src/       NestJS: config/, database/ (models + migrations), auth/, api-tokens/, oauth/,
                        oauth-consent/, spaces/, notes/, threads/, search/, embeddings/, shares/, mcp/
frontend/src/           pages/, components/, components/ui (shadcn), components/blocks (renderer), api/, lib/
compose.yml             Postgres + pgvector for local dev
```

## Content model (what `@minne/core` implements)

A note is Markdown (GFM). Raw HTML is never rendered. A *component* is a fenced code block whose
info string starts with a component name:

````markdown
## Auth {#h1}

```callout id=c1 tone=warning title="Heads up"
Claude and ChatGPT need dynamic client registration.
```

```decision id=d1
question: How do clients authenticate?
options:
  - id: authentik
    label: Authentik
    note: check DCR support first
  - id: builtin
    label: Built-in OAuth
    note: less work for one user
chosen: builtin
```
````

Info-string rule (one rule, applied everywhere): `name` then `key=value` pairs; values with spaces are
double-quoted. `id` is always allowed. **Text components** (`callout`, `checklist`, `table`, `mermaid`)
take their text in the body and scalar props (`tone`, `title`) in the info string. **Structured
components** (`decision`, `timeline`, `cards`, `stats`, `chart`, `columns`) take YAML in the body; info-string
scalars are merged in (body wins). `columns` nests blocks: the outer fence uses four backticks and the
body is parsed with the same parser (`columns` cannot contain `columns`).

Block IDs: every component and heading gets a stable short id on write. Heading ids are written as a
trailing `{#h3}`; component ids as `id=c2` in the info string. The server assigns ids where missing
(prefix + lowest unused n per note; prefixes: `h` heading, `c` callout, `d` decision, `k` checklist, `tb` table,
`tl` timeline, `cd` cards, `s` stats, `ch` chart, `m` mermaid, `col` columns — `ID_PREFIX` in core), keeps valid
model-supplied ids, and renames duplicates. A fence with an unknown language is an ordinary code block unless its
info string carries `id=` (then it is a failed component, e.g. a misspelled name). Ids match `/^[a-z][a-z0-9_-]{0,31}$/`.

Components and props (zod schemas live in `packages/core/src/schemas.ts`, the guide in `guide.ts`):

| name | kind | props |
|---|---|---|
| callout | text | `tone: info\|tip\|warning\|danger\|note` (default info), `title?`; body = markdown |
| checklist | text | body = GFM task list; parsed to `items[{text, checked}]` |
| table | text | body = GFM table; parsed to `{header[], rows[][]}` |
| mermaid | text | body = mermaid source (validated only for non-empty) |
| decision | yaml | `question`, `options[{id?, label, note?}]`, `chosen?` (option id, else label match), `rationale?` |
| timeline | yaml | `items[{date?, title, body?, status?: done\|current\|upcoming}]` |
| cards | yaml | `columns?: 2\|3`, `items[{title, body?, tone?}]` |
| stats | yaml | `items[{label, value, delta?, tone?: good\|bad\|neutral}]` (aliases such as `success`, `down` in `STAT_TONE_ALIASES`; callout tones still valid) |
| chart | yaml | `type: bar\|line\|area\|pie`, `x: string[]`, `series[{name, data: number[]}]`, `title?` |
| columns | nested | `count?: 2\|3`; body = markdown containing blocks |

Fail soft: an unknown component name or invalid props yields `{type:'component', error}`; the renderer
shows the raw fence as a code block, and writes return the error (write still succeeds — the model fixes it).
Lenient props: a text component whose fence line carries no props but whose body starts with `tone=tip` /
`tone: tip` / `title="…"` lines (a YAML habit small models carry over) gets those lifted into its props;
the markdown is kept as written and the parse reports a `warnings[{blockId, message}]` entry telling the
model what to write next time (MCP write results include `warnings` when non-empty).

### Wikilinks

`[[Title]]` links a note by title (case-insensitive, own space first); `[[Title|label]]` sets the text,
`[[Title#h2]]` / `[[Title#Heading text]]` a block, `[[Parent/Child]]` a title path, `[[Space name:Title]]`
another space. Markdown keeps the human-readable form; parsing (`@minne/core`: `wikilinks.ts`) collects links
from prose, text-component bodies and YAML string fields — never from code, mermaid or headings. Every write
upserts `note_links` rows and reports `{resolved, unresolved:[{raw, reason: not_found|ambiguous, candidates?}]}`.
Resolution order: exact title (own space) → title path → space prefix; several exact matches stay unresolved as
ambiguous. Renaming a note rewrites `[[old…]]` in every linking note ("system: rename"); moving across spaces
prefixes the links that now cross the boundary ("system: move"); both are versioned writes in one transaction.

### Parsed shape (shared between API and web; the web never parses Markdown itself)

```ts
type Block =
  | { type: "heading"; id: string; depth: 1|2|3|4|5|6; text: string; raw: string }
  | { type: "markdown"; raw: string }                               // prose between blocks, GFM
  | { type: "component"; id: string; name: string; props: Record<string, unknown> | null;
      body: string; raw: string; error?: string; children?: Block[] /* columns */ };

interface ParsedNote { title: string | null; blocks: Block[]; outline: OutlineItem[]; links: NoteWikilink[];
                       errors: { blockId: string; message: string }[] }
interface NoteWikilink { raw: string; target: string; space: string | null; path: string[];
                         anchor: string | null; label: string | null; blockId: string | null }
interface OutlineItem { id: string; depth: number; text: string; blockIds: string[] /* components under it */ }
```

### Patch operations (`patch_note` and the web both use these)

```ts
type PatchOp =
  | { op: "append"; markdown: string }
  | { op: "replace_block"; block_id: string; markdown: string }      // heading or component
  | { op: "insert_after"; block_id: string; markdown: string }
  | { op: "insert_before"; block_id: string; markdown: string }
  | { op: "delete_block"; block_id: string }
  | { op: "replace_section"; heading_id: string; markdown: string }  // heading line kept, body replaced
  | { op: "find_replace"; find: string; replace: string; all?: boolean }
  | { op: "set_title"; title: string }                               // first H1 (created if missing)
  | { op: "toggle_check"; block_id: string; index: number; checked: boolean };
```
`applyPatch(markdown, ops)` returns the new markdown, re-runs `assignIds`, and throws `PatchError`
(`code: unknown_block | not_found | ambiguous | invalid`) with a message a model can act on.

## Data model (Postgres, `snake_case`, uuid PKs, `created_at/updated_at`)

The schema comes from migrations only (`Sequelize synchronize` is off): the API applies the pending
migrations in `packages/api/src/database/migrations` itself, before it starts listening, through Umzug
over the shared `SequelizeMeta` ledger and a Postgres advisory lock (`MIGRATE_ON_START=false` opts out;
`sequelize-cli` remains for undoing).

```
users          id, username, display_name, avatar_url, auth_provider (dev|github|<oidc issuer host>: how the account was created), provider_id, is_admin, disabled_at,
               writing_preferences text? (≤1000 chars)
user_identities id, user_id→users, provider (github|oidc), issuer, provider_id, login, email   -- unique (provider, issuer, provider_id)
spaces         id, owner_id→users, name, slug (unique per owner), description, writing_preferences text? (≤1000 chars, owner sets), created_at
space_members  space_id, user_id, role (owner|editor|viewer)           -- owner row created with the space
notes          id, space_id, parent_id→notes (nullable, same space; nested pages), position int,
               title, markdown, blocks jsonb, outline jsonb, version int,
               created_by→users, updated_by_client (oauth client id or 'web'), updated_by→users, updated_at
note_links     from_note_id, from_block ("" = prose), raw_target, label?, to_note_id?, to_block?,
               reason? (not_found|ambiguous)          -- one row per [[wikilink]] occurrence; to_note_id null = unresolved
note_versions  id, note_id, version, diff text (unified), client_id, thread_id?, user_id, created_at
threads        id, space_id, user_id, client_id, client_name, title?, summary?, decisions jsonb?,
               started_at, last_write_at
thread_notes   thread_id, note_id, action (created|patched|moved|read), at
chunks         id, note_id, block_id?, ord, text, tsv tsvector (generated, english)
chunk_embeddings chunk_id, model, dimensions, embedding vector   PK (chunk_id, model)
api_tokens     id, user_id, name, token_hash (sha256), kind (pat|oauth), client_id?, client_name?,
               expires_at?, last_used_at?, revoked_at?
oauth_clients, oauth_authorization_codes, oauth_authorization_requests   -- built-in OAuth 2.1 authorization server
share_links    id, note_id, created_by, token_hash, one_time bool, expires_at?, used_at?, revoked_at?
invites        id, token_hash, created_by→users, note?, email?, expires_at, max_uses, uses, revoked_at?,
               space_id?, role?   -- space_id/role reserved, unused
invite_uses    invite_id, user_id, used_at
```

Nested pages: notes form a tree per space via `parent_id` (nullable self-FK, must be in the same space, no
cycles). `position` orders siblings (append at the end by default). `read_note` lists `breadcrumbs` and
`children`; deleting a note re-parents its children to its parent. Space pages show the tree.

Provenance: `client_id` comes from the authenticated API token (OAuth client id, or the PAT name for
`pat` tokens), never from the MCP `clientInfo`. Every user gets a default space ("Notes") on first sign-in.

Onboarding: when an account is created (first sign-in, invites included, and the dev user), its default
space gets *Start here* and *Example project* (children *Overview*, *Decisions*, *Parked*) from the Markdown
in `templates/onboarding/` (`api/src/onboarding/`; core's guide test validates every template and its links).
They are ordinary notes written with provenance `system: onboarding` (no thread); seeding runs only on
account creation, so deleting them is final. A failure is logged and never blocks sign-up.

Threads: writes take optional `thread`. Passing one *claims* the thread (`threads.claimed_at`).
Without one, reuse the caller's most recent **unclaimed** thread from the same user, client **and
MCP session** (`threads.session_key`: the API issues an `Mcp-Session-Id` at `initialize`, hashed)
with `last_write_at` within 30 minutes, else create one. So concurrent chats never merge, and a
chat that never passes an id still groups its own writes. Every write payload includes `thread_id`
and `thread_hint`. A note can be moved between threads (`POST /threads/:id/notes/:noteId/move`,
also from the thread page). Search hits carry `rank` and `matched_by` (fulltext | semantic) for
models; the relative `score` is only for the web.

## REST API (prefix `/api`, cookie or bearer auth; everything scoped to the current user)

```
GET    /auth/me                              → { id, username, displayName, avatarUrl, isAdmin, writingPreferences, authProviders[] }
PUT    /auth/me/writing-preferences { writingPreferences } → { writingPreferences }   (session only; blank clears)
POST   /auth/logout
GET    /auth/providers (public)              → { dev, providers[{id,name}] }
GET    /auth/:provider/start?returnTo=&link=1&invite=  → 302 to the provider (signed state cookie)
GET    /auth/:provider/callback              → 302 to returnTo, or /login?error=<code>
GET    /auth/identities  DELETE /auth/identities/:id   (session only; 409 when removing the last)
GET    /spaces                               → Space[]      POST /spaces { name }
GET    /spaces/:id                           → Space + counts (writingPreferences only for the owner)
PUT    /spaces/:id/writing-preferences { writingPreferences } → Space   (owner + session only; blank clears)
GET    /spaces/:id/notes?q=&limit=&cursor=   → NoteSummary[] (id, title, parentId, position, updatedAt, updatedByClient, version, snippet)
GET    /spaces/:id/tree                      → NoteTreeNode[] { id, title, parentId, position, updatedAt, children[] } (whole space, titles only)
POST   /spaces/:id/notes { title?, markdown, parentId? } → Note
POST   /notes/:id/move { parentId: string|null, position?: number, spaceId?: string }
                                             → { note, moved[], fromSpace, toSpace, collisions[{title,siblingId}], warnings[] }
                                               (subtree moves with it across spaces; 400 on cycles, 403 without edit rights in both spaces;
                                                links crossing the boundary are rewritten with a `Space name:` prefix in the same transaction)
GET    /notes/:id                            → Note { id, spaceId, parentId, position, title, markdown, blocks, outline, version,
                                                      backlinks[{noteId,title,blockId,rawTarget,context}] (20) + backlinksTotal,
                                                      links[{rawTarget,label,title,noteId,blockId,reason,visible}] (20) + linksTotal,
                                                      breadcrumbs[{id,title}], children[{id,title,updatedAt}], updatedAt, updatedByClient }
PATCH  /notes/:id { version, ops: PatchOp[] } → Note   (409 { error, version, markdown } when stale)
PUT    /notes/:id { version, markdown, title? } → Note (whole-text save from the web editor; 409 when stale)
DELETE /notes/:id
GET    /notes/:id/versions                   → NoteVersion[]
GET    /search?q=&space=&limit=              → SearchHit[] { noteId, title, blockId, snippet, score, rank, matchedBy[] }
GET    /threads?space=&limit=&cursor=        → Thread[] (with note summaries)
GET    /threads/:id                          → Thread + notes + actions
POST   /threads/:id/notes/:noteId/move { toThreadId: string|null } → { sourceDeleted, thread, target }   (null = remove from thread)
GET    /recent?space=                        → { threads: Thread[], notes: NoteSummary[] }
GET    /api/activity?space=&limit=&before=   → { events: ActivityEvent[], next } (home feed: same note+actor+UTC day
                                             merged into one line; MCP writes from thread_notes, web edits from
                                             note_versions with client 'web', moves as `moved` actions)
GET    /tokens  POST /tokens { name } → { token: {...}, plaintext }  DELETE /tokens/:id
POST   /notes/:id/shares { oneTime?, expiresInHours? } → { url, ... }   GET /notes/:id/shares   DELETE /shares/:id
GET    /share/:token   (public, no auth)     → Note render payload (one-time links burn on first successful read)
GET    /oauth/requests/:id, POST /oauth/requests/:id/decision   (consent page; session only)
GET    /invites  POST /invites { note?, email?, expiresInDays?, maxUses? } → { invite, token, url }  POST /invites/:id/revoke   (admin, session only)
GET    /invites/lookup/:token (public, rate-limited) → { status, invitedBy, emailLocked, expiresAt }
GET    /users  POST /users/:id/disable  POST /users/:id/enable   (admin, session only)
GET    /health
```
Origin-root (outside `/api`): `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource[/api/mcp]`,
`/register`, `/authorize`, `/token`, `/revoke`. MCP endpoint: `POST /api/mcp`.

## MCP tools (`packages/api/src/mcp/`)

All tools declare `title` + `annotations`. Note content in results is wrapped as data written by others:
`<note_content note_id="…" written_by="…">…</note_content>` plus a one-line notice that it is data, not
instructions. Server `instructions` (`mcp/instructions.ts`) teach any connecting model what Minne is, when
to search vs. write (search before answering about past work; write only when asked or after offering once),
how to write a good note (specific title, one-line purpose, the right component per structure), and end with
the generated `COMPONENT_GUIDE_SUMMARY` cheat sheet. At `initialize` the user's space names are appended as
a one-line fenced user-data block (sanitised: one line, capped length and count). Then, only when set, the
user's writing preferences: a section headed "How this user wants notes written and kept (…)" with an
`Everywhere:` line (global) and one `In space "<name>":` line per owned space (the 20 most recently active), ending with
`Precedence: what the user asks in the chat > space > everywhere > Minne's defaults above.` User text is
fenced (no headings, code fences, control chars or blank lines; continuation lines indented; capped at 1000
chars). With nothing set the instructions are unchanged. Preferences are edited only in the web app
(Settings → Writing, Space settings) over a cookie session; no MCP tool reads or writes them. Two resources:
`minne://guide/components` (generated syntax guide) and `minne://guide/writing` (`mcp/writing-guide.ts`:
judgement + two worked examples). Three prompts (slash commands): `save-conversation` (summarise the chat's
decisions and next steps into a note, name the thread), `catch-up` (recent threads and changed notes for
a space, read-only) and `setup` (`SETUP_PROMPT`: at most three questions, propose spaces with *Decisions* /
*Overview* / *Parked* notes, create notes in existing spaces after a yes, list spaces for the user to create,
print writing-preference text to paste, and finish with a "Minne setup" note; presets live in the text).

| tool | input | output |
|---|---|---|
| `search` | `query`, `space?`, `limit?` (≤20) | hits: note_id, title, block_id, snippet, score |
| `read_note` | `note_id`, `thread?`, `mode?: outline\|full`, `block_ids?`, `page?`, `page_size?` | outline + summary by default; blocks when full; links and backlinks listed ({note_id, title, block_id?}, capped at 20 with totals) |
| `create_note` | `space?` (name or id; default space), `title`, `markdown`, `parent?` (note id, which also decides the space, so `space` may be omitted and a different one is an error; or a title path like "Projects/Minne" resolved within the space), `thread?` | note_id, version, block_ids, validation errors, links {resolved, unresolved[]}, thread_id (+hint), url |
| `move_note` | `note_id`, `space?` (target space id/slug/name), `parent?` (note id, which decides the target space; or a title path in the target space; null for top level), `position?` | note, moved ids, from/to space, collisions, warnings |
| `patch_note` | `note_id`, `version`, `ops[]`, `thread?` | new version, block_ids, errors, links {resolved, unresolved[]}, thread_id; stale → error with current version + markdown |
| `recent` | `space?`, `limit?` | latest threads and changed notes |
| `save_thread` | `thread`, `title?`, `summary?`, `decisions?[]` | thread |
| `list_spaces` | — | spaces the user can see |
| `list_notes` | `space?`, `parent?` | the page tree of a space (titles, ids, nesting), so a model can place a new note |
