import { Injectable } from "@nestjs/common";
import { ConfigService as NestConfigService } from "@nestjs/config";

export type AuthMode = "dev" | "github";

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

  get authMode(): AuthMode {
    return this.str("AUTH_MODE", "dev") === "github" ? "github" : "dev";
  }

  get jwtSecret(): string {
    return this.str("JWT_SECRET");
  }

  get jwtExpiresIn(): string {
    return this.str("JWT_EXPIRES_IN", "30d");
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
}
