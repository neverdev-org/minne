import * as Joi from "joi";

/**
 * Every key may also be supplied as `<KEY>_FILE` (Docker secrets); config.module.ts
 * resolves those before validation, so the schema only sees the plain names.
 */
export const configValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid("development", "production", "test").default("development"),
  PORT: Joi.number().integer().default(4301),

  DATABASE_URL: Joi.string().required(),
  // Apply pending migrations before the API starts listening. Set false to keep running
  // them as a separate step (sequelize-cli).
  MIGRATE_ON_START: Joi.boolean().truthy("true", "1").falsy("false", "0").default(true),

  // Comma-separated sign-in methods: dev (fixed auto-signed-in user), github, oidc.
  // AUTH_MODE is the pre-login name of the same setting and still accepted.
  AUTH_PROVIDERS: Joi.string().optional(),
  AUTH_MODE: Joi.string().optional(),
  // dev under NODE_ENV=production is refused unless this is "true" (a throwaway demo only).
  ALLOW_INSECURE_DEV_LOGIN: Joi.string().optional(),
  // Who may create an account: "github:<login>,oidc:<username|email>", "oidc:*", or "*".
  ALLOWED_USERS: Joi.string().allow("").optional(),

  GITHUB_CLIENT_ID: Joi.string().allow("").optional(),
  GITHUB_CLIENT_SECRET: Joi.string().allow("").optional(),

  // Any OIDC issuer; Matrix Authentication Service is the one this was built for.
  OIDC_ISSUER_URL: Joi.string().allow("").optional(),
  OIDC_CLIENT_ID: Joi.string().allow("").optional(),
  OIDC_CLIENT_SECRET: Joi.string().allow("").optional(),
  // Matrix Authentication Service's policy denies anything beyond openid + email (no `profile`).
  OIDC_SCOPES: Joi.string().default("openid email"),
  OIDC_NAME: Joi.string().default("Matrix"),

  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.string().default("30d"),

  // Express "trust proxy": how many reverse proxies sit in front (1 for Caddy), or an
  // address list such as "loopback, uniquelocal", or true/false. Default: 1 in production.
  TRUST_PROXY: Joi.string().allow("").optional(),

  // Public origin users and MCP clients reach. OAuth issuer + redirect URIs derive from it.
  API_BASE_URL: Joi.string().default("http://localhost:4301"),
  FRONTEND_BASE_URL: Joi.string().default("http://localhost:4300"),

  // Embeddings (OpenAI-compatible). Empty API key disables vector search gracefully.
  OPENAI_API_KEY: Joi.string().allow("").optional(),
  OPENAI_BASE_URL: Joi.string().allow("").optional(),
  EMBED_MODEL: Joi.string().default("text-embedding-3-small"),
  EMBED_DIMENSIONS: Joi.number().integer().min(1).default(1536),

  // Error tracking (Sentry-compatible: sentry.io or a self-hosted GlitchTip/Sentry).
  // Empty DSN = fully disabled, the SDK is never initialised. Never set for open-source
  // installs that should not report to someone else's instance.
  SENTRY_DSN: Joi.string().allow("").optional(),
  // Defaults to NODE_ENV when unset.
  SENTRY_ENVIRONMENT: Joi.string().allow("").optional(),
  // Tags events so regressions are traceable; defaults to APP_VERSION (the image tag / git SHA).
  SENTRY_RELEASE: Joi.string().allow("").optional(),
  // DSN handed to the browser at runtime via GET /api/config (never baked into the image).
  SENTRY_WEB_DSN: Joi.string().allow("").optional(),
});
