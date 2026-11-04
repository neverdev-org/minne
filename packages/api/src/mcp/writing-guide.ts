/**
 * The longer writing guide served as the MCP resource `minne://guide/writing` (resource only,
 * not a web page): principles plus two worked examples. Component syntax itself lives in
 * core's generated guide (minne://guide/components); this file is about *judgement*.
 */

export const WRITING_GUIDE_RESOURCE_URI = "minne://guide/writing";

const BT = "```";
const BT4 = "````";

export const WRITING_GUIDE = `# Writing notes in Minne

A note should read well to the user (and to any model later) weeks after the chat that produced
it. Syntax is the other guide (${BT}minne://guide/components${BT}); this one is about judgement.

## Principles

1. **One topic per note.** A note is a decision, a plan, a comparison — not a session log.
   If a chat covers two topics, write two notes and link them.
2. **A specific title.** "Minne auth decision", not "Notes", "Summary" or "2026-11-04".
   The title is how the note gets found again by search and by ${BT}[[wikilinks]]${BT}.
3. **One-line purpose.** The first line says what the note is for, so ${BT}read_note${BT} summaries
   and search snippets make sense without opening the note.
4. **Structure where it helps.** A ${BT}decision${BT} for a choice and its rationale, a
   ${BT}checklist${BT} for next steps, a ${BT}timeline${BT} for a plan, a ${BT}table${BT} for
   comparisons, ${BT}callout tone=warning${BT} for a real risk, ${BT}mermaid${BT} for a flow.
   Everything else is prose. A callout around every paragraph is noise; so is a wall of prose
   where a checklist belongs.
5. **Outcomes, not transcript.** Write what was decided and why, not who said what. Drop the
   back-and-forth, the wrong turns and the small talk.
6. **Link related notes.** ${BT}[[Note title]]${BT} becomes a backlink on the target; link the
   decisions, plans and parent pages a note relates to.
7. **Update, don't duplicate.** Search first; when a note covers the topic, ${BT}patch_note${BT}
   it instead of creating "Auth decision (2)".

## Example: a decision note

${BT4}markdown
# Minne auth decision

How clients (Claude, Claude Code, ChatGPT, the web app) authenticate against Minne's MCP endpoint.

## Decision

${BT}decision id=d1
question: How do clients authenticate?
options:
  - id: authentik
    label: Authentik
    note: check dynamic client registration support first
  - id: builtin
    label: Built-in OAuth
    note: less integration work, ours to maintain
chosen: builtin
rationale: DCR support in Authentik was unverified; built-in OAuth ships now and Authentik stays possible later.
${BT}

## Risks

${BT}callout id=c1 tone=warning title="Client differences"
Claude and ChatGPT need dynamic client registration; test each connector against the real client before release.
${BT}

## Next steps

${BT}checklist id=k1
- [x] Port the OAuth 2.1 + DCR implementation from the agent repo
- [ ] Verify DCR against the Claude and ChatGPT connectors
- [ ] Document API-token minting in settings
${BT}

Related: [[Minne architecture]], [[Release checklist]]
${BT4}

Why it works: the title says exactly what was decided, the first line gives the scope, the
${BT}decision${BT} block carries the options and the rationale (not the debate), risks and follow-ups
are in the blocks that render as such, and the links point at the neighbouring notes.

## Example: a project plan

${BT4}markdown
# Minne launch plan

The steps from the current build to a public v1, with dates and the state of things as of today.

## Roadmap

${BT}timeline id=tl1
items:
  - title: Core + API solid
    date: 2026-11-14
    status: current
    body: Patch semantics, thread grouping, search quality.
  - title: Web renderer polish
    date: 2026-11-28
    body: Component blocks, editor escape hatch, share links.
  - title: Beta with three users
    date: 2026-12-12
    body: Real chats, real notes; fix what hurts.
  - title: Public v1
    date: 2027-01-09
    status: upcoming
${BT}

## Where we are

${BT}stats id=s1
items:
  - label: Notes written
    value: 34
  - label: Search hit rate
    value: 82%
    delta: +6 pts
    tone: good
  - label: Open bugs
    value: 7
    tone: bad
${BT}

## Watch out

${BT}callout id=c2 tone=warning title="Scope"
No WYSIWYG editor for v1; the raw Markdown editor is the escape hatch.
${BT}

Decisions behind this plan: [[Minne auth decision]].
${BT4}

Why it works: dates and status live in the ${BT}timeline${BT} (so ${BT}read_note${BT} outlines show them),
current numbers are ${BT}stats${BT} rather than prose that goes stale silently, and one real risk is
a warning callout instead of a bold paragraph.

## What not to do

- A ${BT}callout${BT}, ${BT}cards${BT} or ${BT}stats${BT} wrapping every paragraph.
- Dumping the chat ("User asked…, I replied…"). Distil it.
- Titles like "Notes", "Summary", "Chat 2026-11-04" or a date.
- A second note "X (2)" when note "X" covers the topic — patch it.
- Re-inventing ids when rewriting a block: keep the ${BT}id=…${BT} / ${BT}{#h2}${BT} so patches and
  links stay stable.
`;
