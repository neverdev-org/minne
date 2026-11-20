// biome-ignore-all lint/suspicious/noAssignInExpressions: the mock router matches routes with `if ((m = path.match(...)))` on purpose.
/**
 * Tiny in-memory mock for `VITE_MOCK=1 npm run dev -w @minne/web`.
 * Enough to render every block type and walk the routes without the API.
 */
import type { Block, PatchOp } from "@/lib/blocks";
import { NO_MOCK } from "./client";
import type { Note, NoteSummary, NoteTreeNode, Share, Thread, ApiToken } from "./types";

const now = () => new Date().toISOString();
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

const SAMPLE_MD = `# Minne auth {#h1}

How clients authenticate against Minne, and what is left to do.

\`\`\`callout id=c1 tone=warning title="Heads up"
Claude and ChatGPT need **dynamic client registration**. See [the spec](https://datatracker.ietf.org/doc/html/rfc7591).
\`\`\`

## Decision {#h2}

\`\`\`decision id=d1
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
\`\`\`

## Next steps {#h3}

\`\`\`checklist id=k1
- [x] Pick OAuth approach
- [ ] Test DCR with Claude
- [ ] Connect Claude Code with a PAT
\`\`\`
`;

const blocks: Block[] = [
  { type: "heading", id: "h1", depth: 1, text: "Minne auth", raw: "# Minne auth {#h1}" },
  {
    type: "markdown",
    raw: "How clients authenticate against Minne, and what is left to do. An external image renders as a chip: ![diagram](https://example.com/images/auth-flow.png) and a [link](https://example.com/docs) stays a link.\n\n| Client | Auth |\n|---|---|\n| Claude | OAuth + DCR |\n| Claude Code | PAT header |\n\n- [ ] inline task list\n- [x] done item",
  },
  {
    type: "component",
    id: "c1",
    name: "callout",
    props: { tone: "warning", title: "Heads up" },
    body: "Claude and ChatGPT need **dynamic client registration**. See [the spec](https://datatracker.ietf.org/doc/html/rfc7591).",
    raw: '```callout id=c1 tone=warning title="Heads up"\nClaude and ChatGPT need **dynamic client registration**.\n```',
  },
  { type: "heading", id: "h2", depth: 2, text: "Decision", raw: "## Decision {#h2}" },
  {
    type: "component",
    id: "d1",
    name: "decision",
    props: {
      question: "How do clients authenticate?",
      options: [
        { id: "authentik", label: "Authentik", note: "check DCR support first" },
        { id: "builtin", label: "Built-in OAuth", note: "less work for one user" },
      ],
      chosen: "builtin",
      rationale: "One user, no IdP to run.",
    },
    body: "",
    raw: "```decision id=d1\n...\n```",
  },
  { type: "heading", id: "h3", depth: 2, text: "Next steps", raw: "## Next steps {#h3}" },
  {
    type: "component",
    id: "k1",
    name: "checklist",
    props: {
      items: [
        { text: "Pick OAuth approach", checked: true },
        { text: "Test DCR with Claude", checked: false },
        { text: "Connect Claude Code with a PAT", checked: false },
      ],
    },
    body: "- [x] Pick OAuth approach\n- [ ] Test DCR with Claude\n- [ ] Connect Claude Code with a PAT",
    raw: "```checklist id=k1\n- [x] Pick OAuth approach\n- [ ] Test DCR with Claude\n```",
  },
  { type: "heading", id: "h4", depth: 2, text: "Plan", raw: "## Plan {#h4}" },
  {
    type: "component",
    id: "t1",
    name: "timeline",
    props: {
      items: [
        { date: "Week 1", title: "Notes over MCP", body: "OAuth + DCR, create/patch/read, search.", status: "done" },
        { date: "Week 2", title: "Threads", body: "Thread ids on writes, recent, timeline view.", status: "current" },
        { date: "Later", title: "Full component set", status: "upcoming" },
      ],
    },
    body: "",
    raw: "```timeline id=t1\n...\n```",
  },
  {
    type: "component",
    id: "s1",
    name: "stats",
    props: {
      items: [
        { label: "Notes", value: 128, delta: "+12", tone: "positive" },
        { label: "Threads", value: 34, delta: "-3" },
        { label: "Search p95", value: "140 ms", delta: "0" },
      ],
    },
    body: "",
    raw: "```stats id=s1\n...\n```",
  },
  {
    type: "component",
    id: "ch1",
    name: "chart",
    props: {
      type: "bar",
      title: "Writes per client",
      x: ["Mon", "Tue", "Wed", "Thu", "Fri"],
      series: [
        { name: "Claude", data: [3, 5, 2, 8, 6] },
        { name: "Claude Code", data: [1, 4, 6, 3, 7] },
      ],
    },
    body: "",
    raw: "```chart id=ch1\n...\n```",
  },
  {
    type: "component",
    id: "c2",
    name: "cards",
    props: {
      columns: 3,
      items: [
        { title: "Authentik", body: "External IdP, DCR unclear.", tone: "note" },
        { title: "Built-in", body: "Small OAuth 2.1 server with DCR.", tone: "tip" },
        { title: "Static header", body: "Claude Code only.", tone: "warning" },
      ],
    },
    body: "",
    raw: "```cards id=c2\n...\n```",
  },
  {
    type: "component",
    id: "m1",
    name: "mermaid",
    props: null,
    body: "flowchart LR\n  Claude --> MCP[MCP server]\n  CC[Claude Code] --> MCP\n  MCP --> PG[(Postgres)]",
    raw: "```mermaid id=m1\nflowchart LR\n```",
  },
  {
    type: "component",
    id: "tb1",
    name: "table",
    props: {
      header: ["Client", "Auth", "Status"],
      rows: [
        ["Claude", "OAuth", "todo"],
        ["Claude Code", "PAT", "done"],
      ],
    },
    body: "",
    raw: "```table id=tb1\n...\n```",
  },
  {
    type: "component",
    id: "co1",
    name: "columns",
    props: { count: 2 },
    body: "",
    raw: "````columns id=co1\n...\n````",
    children: [
      { type: "markdown", raw: "**Left column.** Plain prose next to a callout." },
      {
        type: "component",
        id: "c3",
        name: "callout",
        props: { tone: "tip" },
        body: "Right column callout.",
        raw: "```callout id=c3 tone=tip\nRight column callout.\n```",
      },
    ],
  },
  {
    type: "component",
    id: "x1",
    name: "gauge",
    props: null,
    body: "value: 3",
    raw: "```gauge id=x1\nvalue: 3\n```",
    error: 'unknown component "gauge"',
  },
];

const notes: Record<string, Note> = {
  n1: {
    id: "n1",
    spaceId: "s1",
    parentId: null,
    position: 0,
    title: "Minne auth",
    markdown: SAMPLE_MD,
    blocks,
    outline: [
      { id: "h1", depth: 1, text: "Minne auth", blockIds: ["c1"] },
      { id: "h2", depth: 2, text: "Decision", blockIds: ["d1"] },
      { id: "h3", depth: 2, text: "Next steps", blockIds: ["k1"] },
      { id: "h4", depth: 2, text: "Plan", blockIds: ["t1", "s1", "ch1", "c2", "m1", "tb1", "co1", "x1"] },
    ],
    version: 4,
    backlinks: [
      { noteId: "n2", title: "Weekly review", blockId: "", rawTarget: "Minne auth", context: "See [[Minne auth]]." },
    ],
    backlinksTotal: 1,
    links: [{ rawTarget: "OAuth spike", noteId: null, title: null, reason: "not_found", visible: true }],
    linksTotal: 1,
    breadcrumbs: [],
    children: [{ id: "n2", title: "Weekly review", updatedAt: ago(90) }],
    updatedAt: ago(12),
    updatedByClient: "claude-code",
  },
  n2: {
    id: "n2",
    spaceId: "s1",
    parentId: "n1",
    position: 0,
    title: "Weekly review",
    markdown: "# Weekly review\n\nSee [[Minne auth]].",
    blocks: [
      { type: "heading", id: "h1", depth: 1, text: "Weekly review", raw: "# Weekly review {#h1}" },
      { type: "markdown", raw: "See [[Minne auth]]." },
    ],
    outline: [{ id: "h1", depth: 1, text: "Weekly review", blockIds: [] }],
    version: 1,
    backlinks: [],
    backlinksTotal: 0,
    links: [{ rawTarget: "Minne auth", noteId: "n1", title: "Minne auth", reason: null, visible: true }],
    linksTotal: 1,
    breadcrumbs: [{ id: "n1", title: "Minne auth" }],
    children: [],
    updatedAt: ago(90),
    updatedByClient: "web",
  },
};

const summary = (n: Note): NoteSummary => ({
  id: n.id,
  spaceId: n.spaceId,
  title: n.title,
  parentId: n.parentId,
  position: n.position,
  updatedAt: n.updatedAt,
  updatedByClient: n.updatedByClient,
  version: n.version,
  snippet: n.markdown.split("\n").find((l) => l && !l.startsWith("#")) ?? "",
});

const threads: Thread[] = [
  {
    id: "t1",
    spaceId: "s1",
    clientId: "claude-code",
    clientName: "Claude Code",
    title: "Auth approach",
    summary: "Picked built-in OAuth with DCR; Claude Code uses a PAT header.",
    decisions: ["Built-in OAuth 2.1 server", "PAT for Claude Code"],
    startedAt: ago(60),
    lastWriteAt: ago(12),
    notes: [summary(notes.n1), summary(notes.n2)],
    actions: [
      { noteId: "n1", action: "created", at: ago(60) },
      { noteId: "n2", action: "read", at: ago(40) },
      { noteId: "n1", action: "patched", at: ago(12) },
    ],
  },
];

let tokens: ApiToken[] = [{ id: "tk1", name: "laptop", kind: "pat", createdAt: ago(3000), lastUsedAt: ago(5) }];
let shares: Share[] = [];

function tree(): NoteTreeNode[] {
  const all = Object.values(notes);
  const node = (n: Note): NoteTreeNode => ({
    id: n.id,
    title: n.title,
    parentId: n.parentId,
    position: n.position,
    updatedAt: n.updatedAt,
    children: all.filter((c) => c.parentId === n.id).map(node),
  });
  return all.filter((n) => !n.parentId).map(node);
}

function applyToggle(note: Note, op: Extract<PatchOp, { op: "toggle_check" }>) {
  const b = note.blocks.find((x) => x.type === "component" && x.id === op.block_id);
  if (b && b.type === "component" && b.props && Array.isArray(b.props.items)) {
    const items = b.props.items as { text: string; checked: boolean }[];
    if (items[op.index]) items[op.index] = { ...items[op.index], checked: op.checked };
  }
}

const mockWritingPreferences: { me: string | null; s1: string | null } = { me: null, s1: null };

export async function handle(
  method: string,
  path: string,
  body: unknown,
  query?: Record<string, unknown>,
): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 120));
  const b = (body ?? {}) as Record<string, unknown>;
  let m: RegExpMatchArray | null;

  if (path === "/auth/me/writing-preferences" && method === "PUT") {
    mockWritingPreferences.me = String(b.writingPreferences ?? "").trim() || null;
    return { writingPreferences: mockWritingPreferences.me };
  }
  if (path === "/spaces/s1/writing-preferences" && method === "PUT") {
    mockWritingPreferences.s1 = String(b.writingPreferences ?? "").trim() || null;
    return { id: "s1", name: "Notes", slug: "notes", role: "owner", writingPreferences: mockWritingPreferences.s1 };
  }
  if (path === "/auth/me")
    return {
      id: "u1",
      username: "dev",
      displayName: "Dev user",
      avatarUrl: null,
      isAdmin: true,
      writingPreferences: mockWritingPreferences.me,
      authProviders: ["dev", "github", "oidc"],
    };
  if (path === "/auth/logout") return undefined;
  if (path === "/auth/providers")
    return {
      dev: true,
      providers: [
        { id: "github", name: "GitHub" },
        { id: "oidc", name: "Matrix" },
      ],
    };
  if (path === "/auth/identities" && method === "GET")
    return [
      {
        id: "i1",
        provider: "github",
        providerName: "GitHub",
        issuer: "github.com",
        login: "dev",
        email: null,
        createdAt: now(),
      },
    ];
  if (path.startsWith("/auth/identities/") && method === "DELETE") return undefined;
  if (path === "/spaces") return [{ id: "s1", name: "Notes", slug: "notes" }];
  if (path === "/spaces/s1")
    return {
      id: "s1",
      name: "Notes",
      slug: "notes",
      noteCount: 2,
      threadCount: 1,
      role: "owner",
      writingPreferences: mockWritingPreferences.s1,
    };
  if (path === "/spaces/s1/tree") return tree();
  if (path === "/spaces/s1/notes" && method === "GET") {
    const q = String(query?.q ?? "").toLowerCase();
    return Object.values(notes)
      .filter((n) => !q || (n.title ?? "").toLowerCase().includes(q) || n.markdown.toLowerCase().includes(q))
      .map(summary);
  }
  if (path === "/spaces/s1/notes" && method === "POST") {
    const id = `n${Object.keys(notes).length + 1}`;
    const title = (b.title as string) || "Untitled";
    const n: Note = {
      id,
      spaceId: "s1",
      parentId: (b.parentId as string) ?? null,
      position: 0,
      title,
      markdown: b.markdown as string,
      blocks: [{ type: "markdown", raw: b.markdown as string }],
      outline: [],
      version: 1,
      backlinks: [],
      links: [],
      breadcrumbs: [],
      children: [],
      updatedAt: now(),
      updatedByClient: "web",
    };
    notes[id] = n;
    return n;
  }
  if ((m = path.match(/^\/notes\/([^/]+)$/))) {
    const n = notes[m[1]];
    if (!n) throw new (await import("./client")).ApiError(404, { error: "not found" });
    if (method === "GET") return n;
    if (method === "DELETE") {
      delete notes[m[1]];
      return undefined;
    }
    if (b.version !== n.version) {
      throw new (await import("./client")).ApiError(409, {
        error: "stale version",
        version: n.version,
        markdown: n.markdown,
      });
    }
    if (method === "PATCH") {
      for (const op of b.ops as PatchOp[]) if (op.op === "toggle_check") applyToggle(n, op);
    }
    if (method === "PUT") {
      n.markdown = b.markdown as string;
      n.blocks = [{ type: "markdown", raw: n.markdown }];
    }
    n.version += 1;
    n.updatedAt = now();
    n.updatedByClient = "web";
    return n;
  }
  if ((m = path.match(/^\/notes\/([^/]+)\/move$/))) {
    const n = notes[m[1]];
    n.parentId = (b.parentId as string | null) ?? null;
    return n;
  }
  if ((m = path.match(/^\/notes\/([^/]+)\/versions$/))) return [];
  if ((m = path.match(/^\/notes\/([^/]+)\/shares$/))) {
    if (method === "GET") return shares.filter((s) => s.noteId === m![1] && !s.revokedAt);
    const s: Share = {
      id: `sh${shares.length + 1}`,
      noteId: m[1],
      url: `${window.location.origin}/s/mock-${shares.length + 1}`,
      oneTime: !!b.oneTime,
      expiresAt: b.expiresInHours ? new Date(Date.now() + Number(b.expiresInHours) * 3600_000).toISOString() : null,
      createdAt: now(),
    };
    shares.push(s);
    return s;
  }
  if ((m = path.match(/^\/shares\/([^/]+)$/))) {
    shares = shares.filter((s) => s.id !== m![1]);
    return undefined;
  }
  if ((m = path.match(/^\/share\/([^/]+)$/))) {
    if (m[1] === "gone") throw new (await import("./client")).ApiError(410, { error: "link used" });
    const n = notes.n1;
    return { id: n.id, title: n.title, blocks: n.blocks, outline: n.outline, updatedAt: n.updatedAt };
  }
  if (path === "/search") {
    const q = String(query?.q ?? "").toLowerCase();
    if (!q) return [];
    return Object.values(notes)
      .filter((n) => n.markdown.toLowerCase().includes(q) || (n.title ?? "").toLowerCase().includes(q))
      .map((n) => ({
        noteId: n.id,
        title: n.title,
        blockId: n.blocks.find((x) => x.type !== "markdown")?.id ?? null,
        snippet: n.markdown.slice(0, 160),
        score: 0.8,
        rank: 1,
        matchedBy: ["fulltext"],
      }));
  }
  if (path === "/threads") return threads;
  if ((m = path.match(/^\/threads\/([^/]+)$/))) return threads.find((t) => t.id === m![1]);
  if (path === "/recent") return { threads, notes: Object.values(notes).map(summary) };
  if (path === "/activity") {
    const events = threads
      .flatMap((t) =>
        (t.actions ?? [])
          .filter((a) => a.action !== "read")
          .map((a) => ({
            id: `${a.action}:${a.noteId}:client:${t.clientId}:${String(a.at).slice(0, 10)}`,
            at: a.at,
            day: String(a.at).slice(0, 10),
            kind: a.action,
            note: { id: a.noteId, title: notes[a.noteId]?.title ?? "Untitled", spaceId: t.spaceId, spaceName: "Notes" },
            actor: { kind: "client" as const, clientId: t.clientId, clientName: t.clientName },
            count: 1,
            threadIds: [t.id],
          })),
      )
      .sort((x, y) => String(y.at).localeCompare(String(x.at)));
    return { events, next: null };
  }
  if (path === "/tokens" && method === "GET") return tokens;
  if (path === "/tokens" && method === "POST") {
    const t: ApiToken = { id: `tk${tokens.length + 1}`, name: b.name as string, kind: "pat", createdAt: now() };
    tokens.push(t);
    return { token: t, plaintext: `mn_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}` };
  }
  if ((m = path.match(/^\/tokens\/([^/]+)$/))) {
    tokens = tokens.filter((t) => t.id !== m![1]);
    return undefined;
  }
  if (path === "/invites" && method === "GET") return [];
  if (path === "/users" && method === "GET")
    return [
      {
        id: "u1",
        username: "dev",
        displayName: "Dev user",
        avatarUrl: null,
        authProvider: "dev",
        isAdmin: true,
        disabledAt: null,
        createdAt: now(),
      },
    ];
  if (path.startsWith("/invites/lookup/"))
    return {
      status: "active",
      invitedBy: "Dev user",
      emailLocked: false,
      expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    };
  if ((m = path.match(/^\/oauth\/requests\/([^/]+)$/)))
    return { id: m[1], clientName: "Claude", redirectOrigin: "https://claude.ai", scopes: ["notes"] };
  if ((m = path.match(/^\/oauth\/requests\/([^/]+)\/decision$/))) return { redirectTo: "/" };

  return NO_MOCK;
}
