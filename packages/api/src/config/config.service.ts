import { Injectable } from "@nestjs/common";
import { ConfigService as NestConfigService } from "@nestjs/config";

export type AuthProviderId = "dev" | "github" | "oidc";
const AUTH_PROVIDER_IDS: AuthProviderId[] = ["dev", "github", "oidc"];

@Injectable()
export class ConfigService {
  constructor(private readonly nest: NestConfigService) {}

  private str(key: string, fallback = ""): string {
    const v = this.nest.get<unknown>(key);
    return v === undefined || v === null ? fallback : String(v);
  }

  /**
   * Env-sourced values reach NestConfigService as strings (validated env wins over
   * the coerced `load:` config) and `get<number>` does not convert, so coerce here.
   */
  private num(key: string, fallback: number): number {
    const n = Number(this.nest.get<unknown>(key));
    return Number.isFinite(n) && n > 0 ? n : fallback;
  }

  get nodeEnv(): string {
    return this.str("NODE_ENV", "development");
  }

  get isProduction(): boolean {
    return this.nodeEnv === "production";
  }

  get port(): number {
    return this.num("PORT", 4301);
  }

  get databaseUrl(): string {
    return this.str("DATABASE_URL");
  }

  /** Apply pending migrations before the API starts listening. On by default; `false` opts out. */
  get migrateOnStart(): boolean {
    const v = this.nest.get<unknown>("MIGRATE_ON_START");
    if (typeof v === "boolean") return v;
    const raw = String(v ?? "true")
      .trim()
      .toLowerCase();
    return !(raw === "false" || raw === "0");
  }

  /**
   * Enabled sign-in methods, in the order they were listed. Unknown names are dropped.
   * Unset: `dev` in development, nothing in production (the API then refuses to start with a
   * message naming the setting, instead of signing every visitor in as admin).
   */
  get authProviders(): AuthProviderId[] {
    const raw = this.str("AUTH_PROVIDERS") || this.str("AUTH_MODE") || (this.isProduction ? "" : "dev");
    const ids = raw
      .split(",")
      .map((p) => p.trim().toLowerCase())
      .filter((p): p is AuthProviderId => (AUTH_PROVIDER_IDS as string[]).includes(p));
    return [...new Set(ids)];
  }

  get devLoginEnabled(): boolean {
    return this.authProviders.includes("dev");
  }

  /** Explicit opt-in to the dev provider under NODE_ENV=production (a demo box, never a real instance). */
  get allowInsecureDevLogin(): boolean {
    const raw = this.str("ALLOW_INSECURE_DEV_LOGIN").toLowerCase();
    return raw === "true" || raw === "1";
  }

  get allowedUsers(): string {
    return this.str("ALLOWED_USERS");
  }

  get github(): { clientId: string; clientSecret: string } {
    return { clientId: this.str("GITHUB_CLIENT_ID").trim(), clientSecret: this.str("GITHUB_CLIENT_SECRET").trim() };
  }

  get oidc(): { issuerUrl: string; clientId: string; clientSecret: string; scopes: string; name: string } {
    return {
      issuerUrl: this.str("OIDC_ISSUER_URL").trim().replace(/\/+$/, ""),
      clientId: this.str("OIDC_CLIENT_ID").trim(),
      clientSecret: this.str("OIDC_CLIENT_SECRET").trim(),
      scopes: this.str("OIDC_SCOPES", "openid email").trim() || "openid email",
      name: this.str("OIDC_NAME", "Matrix").trim() || "Matrix",
    };
  }

  get jwtSecret(): string {
    return this.str("JWT_SECRET");
  }

  get jwtExpiresIn(): string {
    return this.str("JWT_EXPIRES_IN", "30d");
  }

  /**
   * Value for Express's `trust proxy`. Behind a reverse proxy the rate limiter in the
   * MCP SDK's OAuth router refuses `X-Forwarded-For` unless this is set, and `req.ip`
   * would be the proxy. Production defaults to one hop (Caddy); dev to none.
   */
  get trustProxy(): boolean | number | string {
    const raw = this.str("TRUST_PROXY").trim();
    if (!raw) return this.isProduction ? 1 : false;
    if (raw === "true") return true;
    if (raw === "false") return false;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : raw;
  }

  /** Public base URL of this API (may or may not carry a trailing /api). */
  get apiBaseUrl(): string {
    return this.str("API_BASE_URL", "http://localhost:4301");
  }

  /**
   * Bare origin (scheme + host + port) used for the OAuth issuer and every
   * `.well-known` URL. Strip trailing slashes before and after removing a `/api`
   * suffix so "https://host/api/" cannot leak its prefix into the issuer.
   */
  get apiOrigin(): string {
    return this.apiBaseUrl
      .replace(/\/+$/, "")
      .replace(/\/api$/, "")
      .replace(/\/+$/, "");
  }

  get frontendBaseUrl(): string {
    return this.str("FRONTEND_BASE_URL", "http://localhost:4300").replace(/\/+$/, "");
  }

  get openaiApiKey(): string | undefined {
    const v = this.str("OPENAI_API_KEY").trim();
    return v ? v : undefined;
  }

  get openaiBaseUrl(): string | undefined {
    const v = this.str("OPENAI_BASE_URL").trim();
    return v ? v : undefined;
  }

  get embedModel(): string {
    return this.str("EMBED_MODEL", "text-embedding-3-small");
  }

  get embedDimensions(): number {
    return this.num("EMBED_DIMENSIONS", 1536);
  }

  /** Sentry DSN; empty (default) disables error tracking entirely. */
  get sentryDsn(): string | undefined {
    const v = this.str("SENTRY_DSN").trim();
    return v ? v : undefined;
  }

  /** DSN for the web app, served to the browser by GET /api/config; empty = web tracking off. */
  get sentryWebDsn(): string | undefined {
    const v = this.str("SENTRY_WEB_DSN").trim();
    return v ? v : undefined;
  }

  get sentryEnvironment(): string {
    return this.str("SENTRY_ENVIRONMENT").trim() || this.nodeEnv;
  }

  /** Release tag for events: SENTRY_RELEASE, else the baked APP_VERSION (image tag / git SHA). */
  get sentryRelease(): string | undefined {
    const v = this.str("SENTRY_RELEASE").trim() || this.str("APP_VERSION").trim();
    return v && v !== "dev" ? v : undefined;
  }
}
