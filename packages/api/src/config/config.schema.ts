import * as Joi from "joi";

/**
 * Every key may also be supplied as `<KEY>_FILE` (Docker secrets); config.module.ts
 * resolves those before validation, so the schema only sees the plain names.
 */
export const configValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid("development", "production", "test")
    .default("development"),
  PORT: Joi.number().integer().default(4301),

  DATABASE_URL: Joi.string().required(),

  AUTH_MODE: Joi.string().valid("dev", "github").default("dev"),
  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.string().default("30d"),

  // Public origin users and MCP clients reach. OAuth issuer + redirect URIs derive from it.
  API_BASE_URL: Joi.string().default("http://localhost:4301"),
  FRONTEND_BASE_URL: Joi.string().default("http://localhost:4300"),

  // Embeddings (OpenAI-compatible). Empty API key disables vector search gracefully.
  OPENAI_API_KEY: Joi.string().allow("").optional(),
  OPENAI_BASE_URL: Joi.string().allow("").optional(),
  EMBED_MODEL: Joi.string().default("text-embedding-3-small"),
  EMBED_DIMENSIONS: Joi.number().integer().min(1).default(1536),
});
