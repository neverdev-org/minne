# Minne — Architecture v1

Self-hosted MCP server for notes that look good. Models write Markdown with a small set of component blocks, Minne renders them with a consistent design, and every conversation leaves a thread you can find again.

Single user. Docker Swarm stack behind Caddy on a personal VPS.

## Changes from v0

- **Cut:** raw HTML pages and Excalidraw boards in v1. Components + Mermaid cover the visual need.
- **New:** Markdown + component blocks as the single content format, rendered by a shadcn/ui-style component set.
- **New:** threads are built from writes, not from a wrap-up tool call.
- **New:** patch operations instead of whole-note overwrites.
- **Moved to week 1:** hybrid search, OAuth with dynamic client registration (DCR), a second client.
- **Cut:** MinIO. Images on a local volume or in Postgres. Git mirror is explicitly read-only.

## System overview

```
Claude ──┐
Claude Code ──┤  MCP (streamable HTTP) + OAuth 2.1 + DCR
ChatGPT (later) ──┤
You (web/phone) ──┤  HTTPS
                  ▼
               Caddy   (/mcp → MCP server, / → web app)
          ┌──────┴──────┐
     MCP server       Web app
     (tools, component guide, built-in OAuth)   (React renderer, threads timeline, search)
          └──────┬──────┘
        Domain core (shared TS package: parse + validate blocks, patch, threads, search)
          ┌──────┴──────┐
   Postgres 16 + pgvector     File store (local volume, images)
          │
   Git mirror (read-only, nightly, plain .md — browse in Obsidian, don't edit)
```

The MCP server and web app both go through the domain core, so writes from Claude and edits from the web follow the same rules.

## Content model

A note is Markdown. Plain text renders as clean typography. Richer content is a fenced block whose language is a component name and whose body is YAML props. Raw HTML is never rendered.

````markdown
# Minne auth

```decision id=d1
question: How do clients authenticate?
options:
  - label: Authentik
    note: check DCR support first
  - label: Built-in OAuth
    note: less work for one user
chosen: Built-in OAuth
```

```callout id=c1 tone=warning
Claude and ChatGPT need dynamic client registration.
```

```checklist id=k1
- [x] Pick OAuth approach
- [ ] Test DCR with Claude
```
````

### Starter components

| Component | Use | Key props |
|---|---|---|
| callout | Warnings, tips, takeaways | tone, title, body |
| decision | A choice and why | question, options[], chosen |
| checklist | Next steps | GFM task list |
| table | Comparisons | GFM table |
| timeline | Plans, phases, history | items[]: date, title, body |
| cards | Options side by side | items[]: title, body, tone |
| stats | Headline numbers | items[]: label, value, delta |
| chart | Data the model supplies | type, x, series[] |
| mermaid | Flowcharts, architecture, sequences | Mermaid source |
| columns | Blocks next to each other | count, nested blocks |

### Rules

- **Layout, not position.** Only `columns` and `cards` arrange things. No x/y coordinates.
- **Variants, not CSS.** Models pick `tone` / `size` from fixed lists; the theme decides the look.
- **Fail soft.** Invalid props render as a plain code block, and the write returns a validation error the model can fix.
- **Stable block IDs.** The server adds an `id` to every component and heading on write, so patches can target one block.
- The component guide is an MCP resource and is summarised in the server instructions.

## Threads from writes

Every write tool takes an optional `thread` argument. The first write without one creates a thread and returns its ID, with a reminder to pass it on later writes. A thread is the set of notes touched in one conversation, plus client and timestamps. `save_thread` only adds a title/summary; if never called, the thread still exists and is named from its notes.

Note: MCP has no stable conversation ID (`Mcp-Session-Id` is per transport connection), so the thread ID must be carried by the model.

## MCP tools

| Tool | What it does |
|---|---|
| `search` | Hybrid: Postgres FTS + pgvector, merged by rank. Returns titles and snippets. |
| `read_note` | Outline + summary by default; full blocks on request, paginated. Backlinks listed, not expanded. |
| `create_note` | New note in a space, optional `thread`. Returns note ID, block IDs, thread ID. |
| `patch_note` | Append, replace block by ID, replace section by heading, insert after block, find/replace. Stale version → error with current text. |
| `recent` | Latest threads and changed notes. |
| `save_thread` | Optional. Title, summary, decisions for the current thread. |

## Data model

```sql
space        (id, name)
note         (id, space_id, title, markdown text, outline jsonb,
              version int, updated_at, updated_by_client)
note_link    (from_note, to_note)              -- from [[wikilinks]]
thread       (id, space_id, oauth_client_id, title?, summary?,
              decisions jsonb?, started_at, last_write_at)
thread_note  (thread_id, note_id, action: created|patched|read)
note_version (note_id, version, diff text, oauth_client_id, at)
chunk        (note_id, block_id, text, embedding vector)
```

- Provenance from the OAuth client ID, never from self-reported `clientInfo`.
- Versions store diffs; consecutive edits from the same thread are merged.

## Stack

| Part | Choice | Why |
|---|---|---|
| MCP server | NestJS + official TS MCP SDK | TS SDK gets spec features first |
| Auth | Small built-in OAuth 2.1 server with DCR | Single user; avoids IdPs without DCR |
| Parsing | remark + zod schema per component | Shared by server and renderer |
| Web app | Vite + React, shadcn/ui, Recharts, Mermaid | Renderer = map of component name → React component |
| Search | Postgres FTS + pgvector | Models search in natural language |
| Deploy | Docker Swarm stack behind Caddy | Existing VPS |

## Build order

1. **Week 1 — notes over MCP in two clients.** OAuth + DCR, `create_note`, `patch_note`, `read_note`, hybrid search. Connect Claude and Claude Code on day one. Web app renders Markdown + callout + checklist. *Start with an OAuth/DCR spike: get Claude connected to an empty server before any note logic.*
2. **Week 2 — threads.** Thread IDs on writes, `recent`, optional `save_thread`, timeline view. Use daily.

**Decision point after week 2:** can you find last week's conversation in under ten seconds, and does moving between Claude and Claude Code feel useful? If not, stop or rethink.

3. **Full component set.** All ten components, validation errors to the model, component guide resource, theme.
4. **In-chat view + ChatGPT.** MCP Apps view rendering a note inside Claude/ChatGPT with the same renderer; connect ChatGPT.
5. **Maybe later.** Excalidraw boards with pinned layout, sandboxed interactive pages on a separate origin, multi-user.

## Open risks

- **High — prompt injection between clients.** Saved text becomes tool output elsewhere. Mark note content in tool results as data written by others, log provenance by OAuth client, consider read-only scopes.
- **High — models forget the thread ID.** Measure in week 2. Fallback: merge threads from the same client within a short time window.
- **Medium — OAuth/DCR takes longer than planned.** Connect one client before writing note logic.
- **Medium — component misuse.** Strict zod schemas, soft rendering, short examples in the guide.
- **Low — large reads fill context.** Outline by default, pagination, size caps.
- **Low — Git mirror edited by mistake.** README marks it read-only; two-way sync only if needed.