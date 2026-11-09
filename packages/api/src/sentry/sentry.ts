import { Logger } from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import type { ConfigService } from "../config/config.service";

const logger = new Logger("Sentry");

let enabled = false;

/**
 * Error tracking only (no tracing, replay or profiling). The SDK is a
 * Sentry-compatible client, so the DSN may point at sentry.io or a self-hosted
 * GlitchTip/Sentry. With no `SENTRY_DSN` this is a no-op and the SDK is never
 * loaded past `init` — other people self-hosting Minne stay private by default.
 */
export function initSentry(config: ConfigService): void {
  const dsn = config.sentryDsn;
  if (!dsn) {
    logger.log("SENTRY_DSN not set — error tracking disabled");
    return;
  }
  Sentry.init({
    dsn,
    environment: config.sentryEnvironment,
    release: config.sentryRelease,
    // Errors only: tracing and transactions are out of scope and off.
    tracesSampleRate: 0,
    // Personal data (IPs, cookies, headers) is never attached; we scrub it regardless.
    maxBreadcrumbs: 20,
    beforeSendTransaction: () => null,
    beforeSend: (event) => scrubEvent(event),
  });
  enabled = Sentry.isInitialized();
  if (enabled) {
    const release = config.sentryRelease;
    logger.log(`Error tracking enabled (${config.sentryEnvironment}${release ? `, release ${release}` : ""})`);
  }
}

export function sentryEnabled(): boolean {
  return enabled;
}

export interface McpErrorContext {
  tool: string;
  requestId?: string;
  userId?: string;
  clientId?: string;
  space?: string | null;
  noteId?: string | null;
  threadId?: string | null;
}

/**
 * Report an unexpected MCP tool failure. Only called for genuine bugs /
 * infrastructure faults (never for the 4xx HttpExceptions a model can act on).
 * Carries the tool name and the ids it was handed — never any note content.
 */
export function captureMcpToolError(err: unknown, ctx: McpErrorContext): void {
  if (!enabled) return;
  Sentry.withScope((scope) => {
    scope.setTag("mcp.tool", ctx.tool);
    scope.setTag("surface", "mcp");
    if (ctx.requestId) scope.setTag("request_id", ctx.requestId);
    if (ctx.userId) scope.setUser({ id: ctx.userId });
    scope.setContext("mcp", {
      tool: ctx.tool,
      space: ctx.space ?? null,
      note_id: ctx.noteId ?? null,
      thread_id: ctx.threadId ?? null,
      client_id: ctx.clientId ?? null,
    });
    Sentry.captureException(err);
  });
}

export { Sentry };

/**
 * Personal data and note bodies never leave the process. Sentry's HTTP layer
 * already omits request bodies unless PII is on, but we drop them (and auth
 * headers/cookies) defensively, and cap any long string a breadcrumb could hold.
 */
const SECRET_HEADERS = ["authorization", "cookie", "set-cookie", "x-api-token"];
export function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  // The SDK fills in the client address even with sendDefaultPii off; the user id is enough.
  if (event.user) delete event.user.ip_address;
  const req = event.request as Record<string, unknown> | undefined;
  if (req) {
    delete req["data"];
    delete req["cookies"];
    delete req["query_string"];
    const headers = req.headers as Record<string, unknown> | undefined;
    if (headers) for (const h of SECRET_HEADERS) delete headers[h];
  }
  if (event.extra) event.extra = scrubValue(event.extra) as Record<string, unknown>;
  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map((b) => scrubValue(b) as typeof b);
  }
  return event;
}

const MAX_STRING = 500;
function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (depth > 4 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = scrubValue(v, depth + 1);
  return out;
}
