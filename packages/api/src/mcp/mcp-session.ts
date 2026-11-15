import { createHash, randomUUID } from "node:crypto";
import type { Request, Response } from "express";

const HEADER = "mcp-session-id";

/**
 * Minne's MCP endpoint is stateless (a fresh server per request), but the
 * protocol lets a server assign a session id at `initialize` that the client
 * must echo on every later request. Two conversations never share one, so it is
 * the signal that keeps their writes in separate threads (threads.session_key).
 * The transport in stateless mode ignores the header, and a client whose
 * session we do not recognise is simply treated as a new conversation.
 *
 * Returns a hash of the id (never the id itself) or null when the client sent
 * none and this is not an initialize request.
 */
export function sessionKeyFor(req: Pick<Request, "headers" | "body">, res: Pick<Response, "setHeader">): string | null {
  if (isInitialize(req.body)) {
    const id = randomUUID();
    res.setHeader(HEADER, id);
    return hashSessionId(id);
  }
  const raw = req.headers[HEADER];
  const id = Array.isArray(raw) ? raw[0] : raw;
  return typeof id === "string" && id.length > 0 && id.length <= 256 ? hashSessionId(id) : null;
}

export function hashSessionId(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, 32);
}

export function isInitialize(body: unknown): boolean {
  const messages = Array.isArray(body) ? body : [body];
  return messages.some((m) => m && typeof m === "object" && (m as { method?: unknown }).method === "initialize");
}
