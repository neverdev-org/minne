import { Controller, Delete, Get, Post, Req, Res, UseFilters } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ConfigService } from "../config/config.service";
import { NotesService } from "../notes/notes.service";
import { SearchService } from "../search/search.service";
import { AuthService } from "../auth/auth.service";
import { SpacesService } from "../spaces/spaces.service";
import { ThreadsService } from "../threads/threads.service";
import type { AuthUser } from "../auth/auth-user";
import { NoAutoLogin } from "../common/decorators/no-auto-login.decorator";
import { McpAuthExceptionFilter } from "./mcp-auth.exception-filter";
import type { WritingPreferences } from "./instructions";
import { buildMcpServer } from "./mcp-tools";
import { isInitialize, sessionKeyFor } from "./mcp-session";

function jsonRpcNotAllowed(id: unknown): Record<string, unknown> {
  return { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id };
}

/**
 * Stateless streamable-HTTP MCP endpoint: a fresh server per request, bound to
 * the authenticated user and the client provenance from their API token.
 */
@ApiExcludeController()
@Controller("mcp")
@NoAutoLogin()
@UseFilters(McpAuthExceptionFilter)
export class McpController {
  constructor(
    private readonly notesService: NotesService,
    private readonly searchService: SearchService,
    private readonly threadsService: ThreadsService,
    private readonly spacesService: SpacesService,
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
  ) {}

  @Post()
  async handle(@Req() req: Request & { user: AuthUser; id?: string }, @Res() res: Response) {
    // Issued at initialize, echoed by the client afterwards: tells conversations apart.
    const sessionKey = sessionKeyFor(req, res);
    // Instructions are only sent with the initialize response, so the user's space
    // names are fetched just then (names only, never note titles or content).
    const spaceNames = isInitialize(req.body)
      ? (await this.spacesService.list(req.user.id).catch(() => [])).map((s) => s.name)
      : undefined;
    // Writing preferences too: only at initialize, read-only here (the web app is the only writer).
    const preferences = isInitialize(req.body) ? await this.writingPreferences(req.user.id) : undefined;
    const server = buildMcpServer(
      {
        notesService: this.notesService,
        searchService: this.searchService,
        threadsService: this.threadsService,
        spacesService: this.spacesService,
        frontendBaseUrl: this.configService.frontendBaseUrl,
        requestId: req.id,
      },
      { ...req.user, sessionKey },
      spaceNames,
      preferences,
    );
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  private async writingPreferences(userId: string): Promise<WritingPreferences | undefined> {
    const [user, spaces] = await Promise.all([
      this.authService.findById(userId).catch(() => null),
      this.spacesService.ownedWritingPreferences(userId).catch(() => []),
    ]);
    return { global: user?.writingPreferences ?? null, spaces };
  }

  @Get()
  handleGet(@Req() req: Request, @Res() res: Response) {
    res.status(405).json(jsonRpcNotAllowed(bodyId(req)));
  }

  @Delete()
  handleDelete(@Req() req: Request, @Res() res: Response) {
    res.status(405).json(jsonRpcNotAllowed(bodyId(req)));
  }
}

function bodyId(req: Request): unknown {
  return req.body && typeof req.body === "object" && "id" in (req.body as object)
    ? (req.body as { id: unknown }).id
    : null;
}
