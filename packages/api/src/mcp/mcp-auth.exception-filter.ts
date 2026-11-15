import { type ArgumentsHost, Catch, type ExceptionFilter, UnauthorizedException } from "@nestjs/common";
import type { Response } from "express";
import type { ConfigService } from "../config/config.service";
import { mcpResourceMetadataUrl } from "./mcp-resource";

/**
 * The MCP endpoint is an OAuth protected resource: a plain 401 leaves capable
 * clients (Claude, Claude Code, the inspector) with no way to discover the
 * authorization flow. Scoped to McpController only.
 */
@Catch(UnauthorizedException)
export class McpAuthExceptionFilter implements ExceptionFilter {
  constructor(private readonly configService: ConfigService) {}

  catch(exception: UnauthorizedException, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();
    const metadataUrl = mcpResourceMetadataUrl(this.configService.apiOrigin);
    const body = exception.getResponse();
    response
      .status(status)
      .set("WWW-Authenticate", `Bearer resource_metadata="${metadataUrl}"`)
      .json(typeof body === "string" ? { statusCode: status, message: body } : body);
  }
}
