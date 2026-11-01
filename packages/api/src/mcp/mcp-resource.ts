/**
 * Path the MCP endpoint is served on, as a single source of truth for
 * `mcpAuthRouter`'s `resourceServerUrl` (main.ts) and the `WWW-Authenticate`
 * pointer in McpAuthExceptionFilter. It includes the global `api` prefix because
 * the SDK mounts at the origin root, outside Nest's prefix.
 */
export const MCP_RESOURCE_PATH = "/api/mcp";

/** Absolute URL of the RFC 9728 protected-resource metadata document. */
export function mcpResourceMetadataUrl(apiOrigin: string): string {
  return `${apiOrigin}/.well-known/oauth-protected-resource${MCP_RESOURCE_PATH}`;
}
