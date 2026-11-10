import * as Sentry from "@sentry/react";

interface PublicConfig {
  sentry: { dsn: string; environment: string; release: string | null } | null;
}

/**
 * Frontend error tracking (errors only — no tracing, replay or profiling).
 * The settings come from the server at runtime (GET /api/config, fed by SENTRY_WEB_DSN),
 * never from the build, so one published image serves everyone: with no web DSN the
 * endpoint says `sentry: null`, the SDK is never initialised, and nothing is sent.
 * The DSN may point at sentry.io or a self-hosted GlitchTip/Sentry.
 */
export async function initSentry(): Promise<void> {
  let config: PublicConfig;
  try {
    const res = await fetch("/api/config", { credentials: "same-origin" });
    if (!res.ok) return;
    config = (await res.json()) as PublicConfig;
  } catch {
    return;
  }
  const web = config.sentry;
  if (!web?.dsn) return;

  Sentry.init({
    dsn: web.dsn,
    environment: web.environment,
    release: web.release ?? undefined,
    tracesSampleRate: 0,
    maxBreadcrumbs: 20,
    // Never leave the browser for note bodies or request payloads.
    beforeSend: (event) => {
      const req = event.request as Record<string, unknown> | undefined;
      if (req) {
        delete req.data;
        delete req.cookies;
        delete req.headers;
      }
      if (event.user) delete event.user.ip_address;
      if (event.extra) event.extra = scrub(event.extra) as Record<string, unknown>;
      return event;
    },
  });
}

const MAX_STRING = 500;
function scrub(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (depth > 4 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = scrub(v, depth + 1);
  return out;
}
