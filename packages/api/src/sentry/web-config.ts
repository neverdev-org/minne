/** What the browser needs to start its own error tracking; null when it is off. */
export interface WebSentryConfig {
  dsn: string;
  environment: string;
  release: string | null;
}

export interface PublicConfig {
  sentry: WebSentryConfig | null;
}

/**
 * Pure builder for GET /api/config. The web DSN is a runtime setting, not a build-time
 * one, so one published image serves everyone: a self-hoster without SENTRY_WEB_DSN gets
 * `sentry: null` and the browser SDK never initialises.
 */
export function publicConfig(settings: {
  sentryWebDsn?: string;
  sentryEnvironment: string;
  sentryRelease?: string;
}): PublicConfig {
  const dsn = settings.sentryWebDsn?.trim();
  if (!dsn) return { sentry: null };
  return { sentry: { dsn, environment: settings.sentryEnvironment, release: settings.sentryRelease ?? null } };
}
