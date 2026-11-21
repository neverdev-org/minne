import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { HttpException, Logger } from "@nestjs/common";
import { z } from "zod";
import type { AuthUser } from "../auth/auth-user";
import type { NotesService, WriteResult } from "../notes/notes.service";
import type { SearchService } from "../search/search.service";
import type { ThreadsService } from "../threads/threads.service";
import type { SpacesService } from "../spaces/spaces.service";
import { COMPONENT_GUIDE } from "../notes/core";
import { captureMcpToolError } from "../sentry/sentry";
import { serverInstructions, type WritingPreferences } from "./instructions";
import { WRITING_GUIDE, WRITING_GUIDE_RESOURCE_URI } from "./writing-guide";
import { blockIdMap } from "../notes/note-helpers";
import { PatchOpSchema, describeZodError } from "../notes/patch-op.schema";
import { THREAD_HINT } from "../threads/thread-window";
import {
  DATA_NOTICE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  formatOutline,
  formatTree,
  paginateBlocks,
  proseSummary,
  selectBlocks,
  wrapNoteContent,
} from "./note-format";

const MCP_NAME = "minne";
const MCP_VERSION = "0.1.0";
export const GUIDE_RESOURCE_URI = "minne://guide/components";

export interface McpDeps {
  notesService: NotesService;
  searchService: SearchService;
  threadsService: ThreadsService;
  spacesService: SpacesService;
  frontendBaseUrl: string;
  /** Per-request id, for correlating a tool failure with its server logs. */
  requestId?: string;
}

type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: true;
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE_ADDITIVE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** `null` from a client means "omitted"; accept it everywhere an argument is optional. */
const optional = <T extends z.ZodTypeAny>(schema: T) => schema.nullable().optional();

const SearchInput = z.object({
  query: z.string().min(1).describe("Natural-language or keyword query"),
  space: optional(z.string()).describe("Space id, slug or name; all accessible spaces when omitted"),
  limit: optional(z.number().int().min(1).max(20)).describe("Max hits (default 10, max 20)"),
});

const ReadNoteInput = z.object({
  note_id: z.string().uuid(),
  thread: optional(z.string().uuid()).describe("Thread id to record this read in"),
  mode: optional(z.enum(["outline", "full"])).describe(
    "outline (default): structure + summary; full: raw blocks, paginated",
  ),
  block_ids: optional(z.array(z.string())).describe("Return only these blocks (headings or components) in full"),
  page: optional(z.number().int().min(1)),
  page_size: optional(z.number().int().min(1).max(MAX_PAGE_SIZE)).describe(
    `Blocks per page in full mode (default ${DEFAULT_PAGE_SIZE})`,
  ),
});

const CreateNoteInput = z.object({
  space: optional(z.string()).describe(
    "Space id, slug or name; when omitted: the parent's space for a parent id, else your default space",
  ),
  title: z.string().min(1).max(255),
  markdown: z.string().describe("GFM Markdown with component fences; the H1 is added from `title` if missing"),
  parent: optional(z.string()).describe(
    'Parent note id (the note is created in the parent\'s space; space may be omitted), or a title path like "Projects/Minne" (case-insensitive, resolved in space or your default space)',
  ),
  thread: optional(z.string().uuid()),
});

const PatchNoteInput = z.object({
  note_id: z.string().uuid(),
  version: z.number().int().min(1).describe("The version you read; a stale version is rejected with the current text"),
  ops: z.array(PatchOpSchema).min(1).max(200),
  thread: optional(z.string().uuid()),
});

const MoveNoteInput = z.object({
  note_id: z.string().uuid(),
  space: optional(z.string()).describe(
    "Space id, slug or name to move the note into; omit to stay in the current space (or to follow a parent id)",
  ),
  parent: optional(z.string()).describe(
    "Parent note id (the note moves into the parent's space) or title path in the target space; null/omitted moves the note to the top level",
  ),
  position: optional(z.number().int().min(0)).describe("Index among siblings (default: last)"),
});

const RecentInput = z.object({
  space: optional(z.string()),
  limit: optional(z.number().int().min(1).max(50)).describe("Per list (default 10)"),
});

const SaveThreadInput = z.object({
  thread: z.string().uuid(),
  title: optional(z.string().max(255)),
  summary: optional(z.string().max(20000)),
  decisions: optional(z.array(z.string().max(2000))).describe("Short statements of what was decided"),
});

const ListNotesInput = z.object({
  space: optional(z.string()),
  parent: optional(z.string()).describe("Only the subtree under this note id or title path"),
});

const EmptyInput = z.object({});

function textAndJson(payload: Record<string, unknown>, text?: string): ToolResult {
  return {
    content: [{ type: "text", text: text ?? JSON.stringify(payload, null, 1) }],
    structuredContent: payload,
  };
}

function errorResult(payload: Record<string, unknown>, text?: string): ToolResult {
  return {
    content: [{ type: "text", text: text ?? JSON.stringify(payload, null, 1) }],
    structuredContent: payload,
    isError: true,
  };
}

/**
 * Map thrown errors to an `isError` result. Nest HttpExceptions (404/403/400/409)
 * carry messages a model can act on; anything else is an opaque internal error.
 */
const logger = new Logger("McpTools");

function toToolResult(
  err: unknown,
  ctx?: { tool: string; user: AuthUser; requestId?: string; args?: Record<string, unknown> },
): ToolResult {
  if (err instanceof HttpException) {
    const body = err.getResponse();
    const payload: Record<string, unknown> =
      typeof body === "object" && body !== null && "error" in (body as object)
        ? (body as Record<string, unknown>)
        : { error: err.message };
    return errorResult(payload);
  }
  // Anything else is a bug or an infrastructure failure: log the stack so the server
  // log explains it, and give the model a code plus the message so it can report it.
  logger.error(`Tool call failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  if (ctx) {
    const a = ctx.args ?? {};
    captureMcpToolError(err, {
      tool: ctx.tool,
      requestId: ctx.requestId,
      userId: ctx.user.id,
      clientId: ctx.user.clientId,
      space: typeof a.space === "string" ? a.space : null,
      noteId: typeof a.note_id === "string" ? a.note_id : null,
      threadId: typeof a.thread === "string" ? a.thread : null,
    });
  }
  return errorResult({ error: "internal_error", message: err instanceof Error ? err.message : String(err) });
}

function invalidInput(error: z.ZodError): ToolResult {
  return errorResult({ error: `Invalid input: ${describeZodError(error)}` });
}

export function buildMcpServer(
  deps: McpDeps,
  user: AuthUser,
  spaceNames?: string[],
  preferences?: WritingPreferences,
): McpServer {
  const server = new McpServer(
    { name: MCP_NAME, version: MCP_VERSION },
    { instructions: serverInstructions(spaceNames, preferences) },
  );
  const noteUrl = (id: string) => `${deps.frontendBaseUrl}/notes/${id}`;

  server.registerResource(
    "component-guide",
    GUIDE_RESOURCE_URI,
    {
      title: "Minne component guide",
      description:
        "How to write notes: Markdown + component fences, props, ids, patch ops. Judgement and worked examples: minne://guide/writing.",
      mimeType: "text/markdown",
    },
    async () => ({ contents: [{ uri: GUIDE_RESOURCE_URI, mimeType: "text/markdown", text: COMPONENT_GUIDE }] }),
  );

  server.registerResource(
    "writing-guide",
    WRITING_GUIDE_RESOURCE_URI,
    {
      title: "Minne writing guide",
      description: "How to write notes worth finding: titles, structure, judgement, two worked examples.",
      mimeType: "text/markdown",
    },
    async () => ({ contents: [{ uri: WRITING_GUIDE_RESOURCE_URI, mimeType: "text/markdown", text: WRITING_GUIDE }] }),
  );

  const writePayload = (result: WriteResult): Record<string, unknown> => ({
    note_id: result.note.id,
    title: result.note.title,
    version: result.note.version,
    space_id: result.note.spaceId,
    parent_id: result.note.parentId ?? null,
    block_ids: blockIdMap(result.parsed.blocks),
    errors: result.parsed.errors.map((e) => ({ block_id: e.blockId, message: e.message })),
    // Accepted leniently (e.g. callout props written in the body): the note is fine, the model should learn.
    ...(result.parsed.warnings.length > 0
      ? { warnings: result.parsed.warnings.map((w) => ({ block_id: w.blockId, message: w.message })) }
      : {}),
    // Wikilinks of this note: counts plus what failed to resolve, so the model can fix typos.
    links: result.links,
    thread_id: result.thread.thread.id,
    // Repeated on every write, not only the first: models drop the id otherwise.
    thread_hint: THREAD_HINT(result.thread.thread.id),
    url: noteUrl(result.note.id),
  });

  const register = (
    name: string,
    config: { title: string; description: string; inputSchema: z.ZodTypeAny; annotations: Record<string, boolean> },
    handler: (args: never) => Promise<ToolResult>,
  ) => {
    // The SDK's generics insist on a raw shape or a schema whose output type it can
    // infer; we validate ourselves (null-tolerant), so register with a loose type.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (server as any).registerTool(name, config, async (input: unknown) => {
      const parsed = config.inputSchema.safeParse(input ?? {});
      if (!parsed.success) return invalidInput(parsed.error);
      try {
        return await handler(parsed.data as never);
      } catch (err) {
        return toToolResult(err, {
          tool: name,
          user,
          requestId: deps.requestId,
          args: parsed.data as Record<string, unknown>,
        });
      }
    });
  };

  register(
    "search",
    {
      title: "Search notes",
      description:
        "Search Minne before answering questions about the user's past work, decisions or plans, and before create_note, to find an existing note instead of a duplicate. Read-only. Hybrid full-text + semantic search over the user's notes. Returns ranked hits with note_id, title, block_id, a snippet and matched_by (fulltext, semantic, or both: a hit found by both legs is much stronger than one found by a single leg; a low-ranked single-leg hit is probably noise); use read_note for the note itself.",
      inputSchema: SearchInput,
      annotations: READ_ONLY,
    },
    async (args: z.infer<typeof SearchInput>) => {
      const space = args.space ? await deps.spacesService.resolve(user.id, args.space) : null;
      const hits = await deps.searchService.search(user, {
        q: args.query,
        spaceId: space?.id,
        limit: args.limit ?? 10,
      });
      const payload = {
        query: args.query,
        hits: hits.map((h) => ({
          note_id: h.noteId,
          title: h.title,
          block_id: h.blockId,
          rank: h.rank,
          matched_by: h.matchedBy,
          snippet: wrapNoteContent(h.noteId, h.writtenBy, h.snippet),
          url: noteUrl(h.noteId),
        })),
      };
      const text = [
        `${hits.length} hit(s) for "${args.query}".`,
        hits.length ? DATA_NOTICE : "",
        ...hits.map(
          (h) =>
            `- #${h.rank} note_id=${h.noteId} title="${h.title}" block_id=${h.blockId ?? "-"} matched_by=${h.matchedBy.join("+")}\n` +
            wrapNoteContent(h.noteId, h.writtenBy, h.snippet),
        ),
      ]
        .filter(Boolean)
        .join("\n");
      return textAndJson(payload, text);
    },
  );

  register(
    "read_note",
    {
      title: "Read a note",
      description:
        "Read-only. Default mode=outline returns the title, headings and component block ids with labels, a short prose summary, breadcrumbs, children, links and backlinks (resolved ones, capped, with totals), plus the version needed for patch_note. mode=full returns raw block markdown paginated (page_size default 30, max 100); block_ids returns just those blocks. Pass thread to record the read.",
      inputSchema: ReadNoteInput,
      annotations: READ_ONLY,
    },
    async (args: z.infer<typeof ReadNoteInput>) => {
      const note = await deps.notesService.requireNote(args.note_id, user);
      if (args.thread) {
        const { thread } = await deps.threadsService.resolve(user, note.spaceId, args.thread);
        await deps.threadsService.touch(thread, note.id, "read");
      }
      const dto = await deps.notesService.toDto(note, user);
      const meta = {
        note_id: dto.id,
        title: dto.title,
        version: dto.version,
        space_id: dto.spaceId,
        parent_id: dto.parentId,
        breadcrumbs: dto.breadcrumbs,
        children: dto.children,
        // Resolved wikilinks and backlinks, capped at 20 each with the total alongside.
        backlinks: dto.backlinks.map((b) => ({
          note_id: b.noteId,
          title: b.title,
          ...(b.blockId ? { block_id: b.blockId } : {}),
        })),
        backlinks_total: dto.backlinksTotal,
        links: dto.links
          .filter((l) => l.noteId)
          .map((l) => ({
            note_id: l.noteId!,
            title: l.title ?? l.rawTarget,
            ...(l.blockId ? { block_id: l.blockId } : {}),
          })),
        links_total: dto.linksTotal,
        updated_at: dto.updatedAt,
        written_by: dto.updatedByClient,
        url: noteUrl(dto.id),
      };

      if (args.block_ids?.length || args.mode === "full") {
        const page = args.block_ids?.length
          ? { ...paginateBlocks(selectBlocks(dto.blocks, args.block_ids), 1, MAX_PAGE_SIZE), selected: true }
          : { ...paginateBlocks(dto.blocks, args.page ?? 1, args.page_size ?? DEFAULT_PAGE_SIZE), selected: false };
        const raw = page.blocks.map((b) => b.raw).join("\n\n");
        const payload = {
          ...meta,
          mode: "full",
          page: page.page,
          page_size: page.pageSize,
          total_blocks: page.totalBlocks,
          total_pages: page.totalPages,
          next_page: page.nextPage,
          truncated: page.truncated,
          blocks: page.blocks.map((b) =>
            b.type === "markdown"
              ? { type: "markdown", markdown: b.raw }
              : {
                  type: b.type,
                  id: b.id,
                  ...(b.type === "component" ? { name: b.name, error: b.error ?? null } : {}),
                  markdown: b.raw,
                },
          ),
          content: wrapNoteContent(dto.id, dto.updatedByClient, raw),
          ...(page.truncated
            ? { hint: "Page cut at the size cap; request a smaller page_size or specific block_ids." }
            : {}),
        };
        const text = [
          JSON.stringify({
            ...meta,
            page: page.page,
            total_pages: page.totalPages,
            next_page: page.nextPage,
            truncated: page.truncated,
          }),
          DATA_NOTICE,
          wrapNoteContent(dto.id, dto.updatedByClient, raw),
        ].join("\n");
        return textAndJson(payload, text);
      }

      const outline = formatOutline(dto.blocks);
      const summary = proseSummary(dto.blocks);
      const body = `Outline:\n${outline.join("\n") || "(no headings or components)"}\n\nSummary:\n${summary || "(no prose)"}`;
      const hint = `Use mode=full (paginated) or block_ids=[…] to read block markdown; patch with version=${dto.version}.`;
      const payload = {
        ...meta,
        mode: "outline",
        block_ids: blockIdMap(dto.blocks),
        outline: wrapNoteContent(dto.id, dto.updatedByClient, outline.join("\n")),
        summary: wrapNoteContent(dto.id, dto.updatedByClient, summary),
        hint,
      };
      const text = [JSON.stringify(meta), DATA_NOTICE, wrapNoteContent(dto.id, dto.updatedByClient, body), hint].join(
        "\n",
      );
      return textAndJson(payload, text);
    },
  );

  register(
    "create_note",
    {
      title: "Create a note",
      description:
        'Search first; prefer patch_note for an existing note. Creates a new note (additive, never overwrites). Title: a specific noun phrase for the outcome, never "Notes" or a date; first line: what the note is for. Markdown may use component fences and [[wikilinks]] (see the component guide). Returns note_id, version, the assigned block ids, component validation errors (the note is still saved), warnings when something was accepted leniently (follow them next time), links (resolved count + unresolved/ambiguous targets to fix), thread_id and the web url. Use parent to nest it under another page; with a parent id the note is created in the parent\'s space (space may be omitted; a different space is an error).',
      inputSchema: CreateNoteInput,
      annotations: WRITE_ADDITIVE,
    },
    async (args: z.infer<typeof CreateNoteInput>) => {
      const { space, parentId } = await deps.notesService.resolvePlacement(user, {
        space: args.space,
        parent: args.parent,
      });
      const result = await deps.notesService.create(space.id, user, {
        title: args.title,
        markdown: args.markdown,
        parentId,
        thread: args.thread ?? null,
      });
      return textAndJson(writePayload(result));
    },
  );

  register(
    "patch_note",
    {
      title: "Patch a note",
      description:
        "Edits an existing note in place with block-level operations (append, replace_block, insert_after/before, delete_block, replace_section, find_replace, set_title, toggle_check). Requires the version you last read; a stale version fails and returns the current version and full markdown so you can retry. Returns the new version, block ids, validation errors, links (resolved count + unresolved/ambiguous targets to fix) and thread_id. Renaming a note rewrites [[old title]] links in other notes (provenance system: rename).",
      inputSchema: PatchNoteInput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args: z.infer<typeof PatchNoteInput>) => {
      try {
        const result = await deps.notesService.patch(args.note_id, user, {
          version: args.version,
          ops: args.ops,
          thread: args.thread ?? null,
        });
        return textAndJson(writePayload(result));
      } catch (err) {
        if (err instanceof HttpException && err.getStatus() === 409) {
          const stale = err.getResponse() as { version: number; markdown: string; message: string };
          const note = await deps.notesService.requireNote(args.note_id, user);
          const payload = {
            error: "stale_version",
            message: stale.message,
            version: stale.version,
            markdown: wrapNoteContent(note.id, note.updatedByClient, stale.markdown),
          };
          const text = [
            `Stale version: the note is at version ${stale.version}. Retry with version=${stale.version} against the current content.`,
            DATA_NOTICE,
            wrapNoteContent(note.id, note.updatedByClient, stale.markdown),
          ].join("\n");
          return errorResult(payload, text);
        }
        throw err;
      }
    },
  );

  register(
    "move_note",
    {
      title: "Move a note",
      description:
        "Moves a note (and its children) under another page (parent = note id or title path) or to the top level (parent omitted), optionally to another space (space = id, slug, or name). Content, version history, threads, and search index are preserved. The caller needs edit rights in both source and target spaces. A parent id decides the target space (a different space argument is an error). Fails on cycles or missing permission. Returns the moved note ids, collisions (same title as a sibling in the target), and warnings (incoming links from the source space). Across spaces, links that now cross a boundary are rewritten with a `Space name:` prefix (provenance system: move).",
      inputSchema: MoveNoteInput,
      annotations: WRITE_IDEMPOTENT,
    },
    async (args: z.infer<typeof MoveNoteInput>) => {
      const note = await deps.notesService.requireNote(args.note_id, user, true);
      const placement = await deps.notesService.resolvePlacement(
        user,
        { space: args.space, parent: args.parent },
        note.spaceId,
      );
      const result = await deps.notesService.move(note.id, user, {
        parentId: placement.parentId,
        position: args.position ?? null,
        targetSpaceId: placement.space.id,
      });
      return textAndJson({
        note_id: result.note.id,
        title: result.note.title,
        parent_id: result.note.parentId,
        position: result.note.position,
        breadcrumbs: result.note.breadcrumbs,
        moved: result.moved,
        from_space: result.fromSpace,
        to_space: result.toSpace,
        collisions: result.collisions.map((c) => ({ title: c.title, sibling_id: c.siblingId })),
        warnings: result.warnings,
        url: noteUrl(result.note.id),
      });
    },
  );

  register(
    "recent",
    {
      title: "Recent activity",
      description:
        "Read-only. The latest threads (conversations that wrote notes) and the most recently changed notes.",
      inputSchema: RecentInput,
      annotations: READ_ONLY,
    },
    async (args: z.infer<typeof RecentInput>) => {
      const space = args.space ? await deps.spacesService.resolve(user.id, args.space) : null;
      const limit = args.limit ?? 10;
      const [threads, notes] = await Promise.all([
        deps.threadsService.list(user, { spaceId: space?.id ?? null, limit }),
        deps.notesService.recent(user, space?.id ?? null, limit),
      ]);
      return textAndJson({
        threads: threads.map((t) => ({
          thread_id: t.id,
          title: t.title,
          named: t.named,
          client: t.clientName,
          summary: t.summary,
          started_at: t.startedAt,
          last_write_at: t.lastWriteAt,
          notes: t.notes.map((n) => ({ note_id: n.id, title: n.title, actions: n.actions.map((a) => a.action) })),
        })),
        notes: notes.map((n) => ({
          note_id: n.id,
          title: n.title,
          parent_id: n.parentId,
          version: n.version,
          updated_at: n.updatedAt,
          written_by: n.updatedByClient,
          url: noteUrl(n.id),
        })),
      });
    },
  );

  register(
    "save_thread",
    {
      title: "Name a thread",
      description:
        "Call this when a conversation that wrote notes is wrapping up: sets a title, a short summary and the decisions made on the thread so the user can find the conversation later. Idempotent: calling again overwrites the fields you pass.",
      inputSchema: SaveThreadInput,
      annotations: WRITE_IDEMPOTENT,
    },
    async (args: z.infer<typeof SaveThreadInput>) => {
      const t = await deps.threadsService.update(user, args.thread, {
        title: args.title ?? undefined,
        summary: args.summary ?? undefined,
        decisions: args.decisions ?? undefined,
      });
      return textAndJson({
        thread_id: t.id,
        title: t.title,
        summary: t.summary,
        decisions: t.decisions,
        notes: t.notes.map((n) => ({ note_id: n.id, title: n.title })),
        url: `${deps.frontendBaseUrl}/threads/${t.id}`,
      });
    },
  );

  register(
    "list_spaces",
    {
      title: "List spaces",
      description: "Read-only. Spaces the user can see; the first owned one is the default for create_note.",
      inputSchema: EmptyInput,
      annotations: READ_ONLY,
    },
    async () => {
      const spaces = await deps.spacesService.list(user.id);
      const defaultSpace = await deps.spacesService.defaultSpace(user.id).catch(() => null);
      return textAndJson({
        spaces: spaces.map((s) => ({
          id: s.id,
          name: s.name,
          slug: s.slug,
          role: s.role,
          default: s.id === defaultSpace?.id,
        })),
      });
    },
  );

  register(
    "list_notes",
    {
      title: "List notes (page tree)",
      description:
        "Read-only. The page tree of a space (ids, titles, nesting), optionally only the subtree under parent. Use it to pick a parent for create_note or move_note.",
      inputSchema: ListNotesInput,
      annotations: READ_ONLY,
    },
    async (args: z.infer<typeof ListNotesInput>) => {
      const space = await deps.spacesService.resolve(user.id, args.space);
      let tree = await deps.notesService.tree(space.id, user);
      let root: { id: string; title: string } | null = null;
      if (args.parent) {
        const parent = await deps.notesService.resolveParentRef(space.id, args.parent);
        root = { id: parent.id, title: parent.title };
        const find = (nodes: typeof tree): typeof tree | null => {
          for (const n of nodes) {
            if (n.id === parent.id) return n.children;
            const hit = find(n.children);
            if (hit) return hit;
          }
          return null;
        };
        tree = find(tree) ?? [];
      }
      const strip = (nodes: typeof tree): { id: string; title: string; updated_at: string; children: unknown[] }[] =>
        nodes.map((n) => ({ id: n.id, title: n.title, updated_at: n.updatedAt, children: strip(n.children) }));
      const payload = { space: { id: space.id, name: space.name }, parent: root, tree: strip(tree) };
      const text = [
        `Space "${space.name}" (${space.id})${root ? ` under "${root.title}"` : ""}:`,
        ...formatTree(strip(tree)),
      ].join("\n");
      return textAndJson(payload, text || "(no notes)");
    },
  );

  server.registerPrompt(
    "save-conversation",
    {
      title: "Save this conversation",
      description: "Summarise this chat's decisions and next steps into a Minne note and name the thread.",
    },
    () => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              "Save what matters from this conversation to Minne.",
              '1. Search for an existing note on the topic; patch it if one fits. Otherwise create a note titled with a specific noun phrase for the outcome (never "Chat summary" or a date).',
              "2. First line: what the note is for. Use a decision block for choices made (with rationale), a checklist for next steps, plain prose for everything else. Keep outcomes and decisions, not the chat transcript.",
              "3. Pass the thread_id from the write to save_thread with a clear title, a two-sentence summary and the decisions made.",
              "4. Tell the user what you saved and link the note.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "catch-up",
    {
      title: "Catch up",
      description: "Show recent threads and changed notes for a space.",
      argsSchema: { space: z.string().optional().describe("Space name or id; all spaces when omitted") },
    },
    (args) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `Get up to speed in Minne${args.space ? ` in the space "${args.space}"` : " across my spaces"}: call the recent tool, skim the latest threads (titles, summaries, decisions) and the most recently changed notes, then tell me in a few bullets what has happened since we last spoke. Read-only — do not write anything.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "setup",
    {
      title: "Set up Minne",
      description: "Plan spaces and notes for how you use Minne, create them, and suggest writing preferences.",
    },
    () => ({
      messages: [{ role: "user" as const, content: { type: "text" as const, text: SETUP_PROMPT } }],
    }),
  );

  return server;
}

/** The `/setup` prompt: the onboarding "wizard", run by the model in the user's own chat. Presets live here. */
export const SETUP_PROMPT = [
  "Help me set up Minne for how I work. Keep it short and friendly.",
  "",
  "1. Ask me at most three short questions, in one message: how I plan to use Minne (projects for work or code, research, personal/family, or a mix); how many active projects I have; whether I work in more than one language. Then wait for my answers.",
  "",
  "2. Call list_spaces and list_notes, then propose a structure: one space per project or area, and in each space a root note *Decisions* (a table, one line per decision: date, decision, link to the block where it was made) plus, for projects, *Overview* (what it is, a timeline, links) and *Parked* (a checklist of tangents). Reuse existing spaces and notes; never duplicate. Show the proposal as a short list and wait for my yes.",
  "",
  "3. After I confirm, create the notes with create_note in spaces that already exist. You cannot create spaces: list the missing ones for me to create in the Minne web app, and offer to continue once they exist.",
  "",
  "4. Write suggested writing preferences for me to paste into space settings (you cannot set them): one global text and one per space, each under 1000 characters, matching my languages. If I want a session ritual, include it: read the space's Decisions note at the start; at the end, save new decisions and open questions and add a line per decision to Decisions.",
  "",
  '5. Finish with a short note "Minne setup" in my default space listing what you created, the spaces still to create and the preference texts. Then tell me what you did and link the notes.',
].join("\n");
