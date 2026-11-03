/**
 * What the guard puts on `req.user`. `clientId`/`clientName` are the write
 * provenance recorded on notes, versions and threads: the OAuth client for
 * OAuth-issued tokens, `pat:<token id>` + the token's name for personal tokens,
 * and `web` for cookie sessions. Never taken from the MCP `clientInfo`.
 */
export interface AuthUser {
  id: string;
  username: string;
  clientId: string;
  clientName: string;
  tokenKind: "session" | "pat" | "oauth";
  /** Hash of the MCP session (see mcp/mcp-session.ts); groups implicit writes. Absent for web sessions. */
  sessionKey?: string | null;
}

export const WEB_CLIENT: Pick<AuthUser, "clientId" | "clientName" | "tokenKind"> = {
  clientId: "web",
  clientName: "Web",
  tokenKind: "session",
};
