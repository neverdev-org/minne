import * as Sentry from "@sentry/react";

/**
 * Frontend error tracking (errors only — no tracing, replay or profiling).
 * Configured purely by Vite build-time env vars; with no VITE_SENTRY_DSN the SDK
 * is never initialised, so a plain or open-source build reports nothing and pays
 * no overhead. The DSN may point at sentry.io or a self-hosted GlitchTip/Sentry.
 */
export function initSentry(): void {
  const env = import.meta.env;
  const dsn = (env.VITE_SENTRY_DSN as string | undefined)?.trim();
  if (!dsn) return;

  Sentry.init({
    dsn,
    environment: (env.VITE_SENTRY_ENVIRONMENT as string | undefined)?.trim() || env.MODE,
    release: (env.VITE_SENTRY_RELEASE as string | undefined)?.trim() || undefined,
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
