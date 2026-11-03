// The component guide a model reads (MCP resource `minne://guide/components`) and its summary
// (MCP server instructions). Keep examples in sync with schemas.ts.

const BT = "```";
const BT4 = "````";

export const COMPONENT_GUIDE = `# Minne component guide

A note is GFM Markdown. Plain text, lists, links and \`[[Wikilinks]]\` render as clean typography;
raw HTML is never rendered. Richer content is a *component*: a fenced code block whose info string
starts with a component name. Use the smallest thing that works: prose plus one or two components.

## Info-string rule

\`${BT}name id=x key=value key="value with spaces"\` — the name first, then \`key=value\` pairs.
Double-quote values with spaces (escape quotes as \\"). \`id\` is always allowed.

- **Text components** (\`callout\`, \`checklist\`, \`table\`, \`mermaid\`): content in the body,
  scalar props (\`tone\`, \`title\`) in the info string.
- **Structured components** (\`decision\`, \`timeline\`, \`cards\`, \`stats\`, \`chart\`): YAML in the
  body. Info-string scalars are merged in (body wins).
- \`columns\`: a four-backtick fence whose body is Markdown with nested blocks.

Unknown names, bad YAML or invalid props do not fail the write: the block renders as a plain
code block and the result lists the error; fix it with \`replace_block\`.

## Components

### callout — warnings, tips, takeaways
\`tone\`: info (default) | tip | warning | danger | note. \`title\` optional. Body is Markdown.
${BT}callout tone=warning title="Heads up"
Claude and ChatGPT need dynamic client registration.
${BT}

### checklist — next steps (GFM task list)
${BT}checklist
- [x] Pick OAuth approach
- [ ] Test DCR with Claude
${BT}

### table — comparisons (GFM table)
${BT}table
| Option | Cost | Notes |
|---|---|---|
| Authentik | high | check DCR |
| Built-in | low | less work |
${BT}

### mermaid — flowcharts, sequences, architecture
${BT}mermaid
flowchart LR
  Claude --> MCP --> Postgres
${BT}

### decision — a choice and why
\`chosen\` names an option \`id\` (or, without ids, a label). Options need at least \`label\`.
${BT}decision
question: How do clients authenticate?
options:
  - id: authentik
    label: Authentik
    note: check DCR support first
  - id: builtin
    label: Built-in OAuth
    note: less work for one user
chosen: builtin
rationale: One user, no IdP to run.
${BT}

### timeline — plans, phases, history
\`status\`: done | current | upcoming. \`date\` and \`body\` optional.
${BT}timeline
items:
  - date: 2026-11-03
    title: OAuth spike
    status: done
  - title: Threads
    body: thread ids on writes, recent, timeline view
    status: current
${BT}

### cards — options side by side
\`columns\`: 2 | 3 (optional). Item \`tone\` as for callout.
${BT}cards
columns: 2
items:
  - title: Postgres FTS
    body: Fast, built in, no extra service.
  - title: pgvector
    body: Semantic search; needs embeddings.
    tone: tip
${BT}

### stats — headline numbers
Item \`tone\`: good | bad | neutral (optional; colours the delta. success/positive and negative are accepted as aliases).
${BT}stats
items:
  - label: Notes
    value: 128
    delta: +12 this week
    tone: good
  - label: Uptime
    value: 99.9%
${BT}

### chart — data you supply
\`type\`: bar | line | area | pie. Every series has one number per \`x\` entry.
${BT}chart
type: bar
title: Writes per client
x: [Mon, Tue, Wed]
series:
  - name: Claude
    data: [4, 7, 3]
${BT}

### columns — blocks next to each other
Four backticks outside, three inside. \`count\`: 2 | 3. \`columns\` cannot contain \`columns\`.
${BT4}columns count=2
${BT}callout tone=tip
Left column.
${BT}

${BT}callout
Right column.
${BT}
${BT4}

## Block ids

Every heading and component gets a stable short id on write: headings as a trailing \`{#h2}\`,
components as \`id=c1\` in the info string. The server adds missing ids, keeps valid ones you
supply (\`^[a-z][a-z0-9_-]{0,31}$\`) and renames duplicates; write results list the ids. Keep the
ids when you rewrite a block so links and patches stay stable. Ordinary paragraphs and lists have
no id: change them with \`find_replace\` or \`replace_section\`.

## Patching (patch_note ops)

Ops apply in order against the note \`version\` you read; a stale version returns the current text.

| op | fields | effect |
|---|---|---|
| append | markdown | add blocks at the end |
| replace_block | block_id, markdown | replace a heading or component (keep its id) |
| insert_after / insert_before | block_id, markdown | add blocks next to one |
| delete_block | block_id | remove a heading line or component |
| replace_section | heading_id, markdown | keep the heading, replace everything under it up to the next heading of the same or higher level |
| find_replace | find, replace, all? | literal text; must match exactly once unless all: true |
| set_title | title | rewrite the first H1 (created if missing) |
| toggle_check | block_id, index, checked | tick/untick the n-th item (0-based) of a checklist |

Example: \`{"op":"toggle_check","block_id":"k1","index":1,"checked":true}\`.

## Writing well

Lead with a short summary; use H2/H3 headings so \`read_note\` outlines are useful. Prose for
explanations, \`checklist\` for next steps, \`decision\` for choices, \`table\`/\`cards\` for comparisons,
\`callout\` sparingly. Link notes with \`[[Note title]]\` (they become backlinks). Variants come from
the fixed lists (tone, status, type); there is no custom styling.
`;

export const COMPONENT_GUIDE_SUMMARY = `Minne stores notes as GFM Markdown with optional component blocks: fenced code blocks whose info
string starts with a component name, then key=value pairs (quote values with spaces).
Raw HTML is never rendered. Read the resource minne://guide/components for the full guide.

Components:
- callout (text) — ${BT}callout tone=warning title="Heads up" + Markdown body. tone: info|tip|warning|danger|note
- checklist (text) — body is a GFM task list (- [ ] / - [x])
- table (text) — body is a GFM table
- mermaid (text) — body is Mermaid source
- decision (yaml) — question, options[{id?, label, note?}], chosen? (option id), rationale?
- timeline (yaml) — items[{date?, title, body?, status?: done|current|upcoming}]
- cards (yaml) — columns?: 2|3, items[{title, body?, tone?}]
- stats (yaml) — items[{label, value, delta?, tone?}]
- chart (yaml) — type: bar|line|area|pie, x: [...], series[{name, data: [...]}], title?
- columns — four-backtick fence (count=2|3) whose body holds other blocks; no nested columns

Invalid blocks do not fail a write: they render as code and the result lists the error to fix.
Every heading ({#h1}) and component (id=c1) gets a stable id on write; write results list them.
Paragraphs have no id: edit them with find_replace or replace_section.
patch_note ops: append, replace_block, insert_after, insert_before, delete_block, replace_section,
find_replace (exactly one match unless all: true), set_title, toggle_check (index is 0-based).
Pass the note version you read; a stale version returns the current text. Pass thread=<id> on
later calls in the same conversation so the notes you touch are grouped.`;
