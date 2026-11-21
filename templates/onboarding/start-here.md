# Start here

Minne keeps your notes in one place that all your AI chats share: Claude, Claude Code and any other MCP client read and write the same notes. Spaces are your projects or areas; notes inside them nest like a wiki.

## Use it from a chat

Ask in plain words, in any connected chat:

- "Search Minne for the release checklist."
- "Save this to Minne." (the model writes a note with decisions, checklists and links like this one)
- "What did we decide about hosting?"

Every chat that writes leaves a *thread*, so you can find the conversation again under Threads.

## One decision, as an example

Decisions are what you want back later, so give them a home: one *Decisions* note per space, one line per decision, linking to the block where it was made.

```decision id=d-where
question: Where should decisions live?
options:
  - id: chat
    label: In the chat history
    note: ruled out, hard to find again and different in every client
  - id: per-note
    label: Only in the note where they came up
    note: fine for the detail, but no overview
  - id: decisions-note
    label: A Decisions note per space
    note: one line each, linking to the full decision block
chosen: decisions-note
rationale: One place to read at the start of a session, and every line points to the detail.
```

## Try this

```checklist id=k-try
- [ ] Connect a client (Settings → Connect a client)
- [ ] Ask a model to save something to Minne
- [ ] Run /setup (or ask "help me set up Minne") to plan your spaces and notes
- [ ] Add writing preferences in space settings
```

## Suggested habits

- **At the start of a session:** read the space's *Decisions* note.
- **At the end:** save new decisions and open questions, and add a line per decision to *Decisions*.

To make that automatic, paste something like this into your writing preferences (or your client's custom instructions):

```text
At the start of a session about this project, read its Decisions note in Minne.
Before we finish, save new decisions and open questions to Minne and add one line
per decision to the Decisions note, linking to the decision block.
```

## More

- [Components](/components): every block Minne renders, with examples.
- [[Example project]]: a small project laid out the suggested way (Overview, Decisions, Parked).

This note is yours: edit it or delete it, it will not come back.
