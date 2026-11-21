import { parse as parseDotenv } from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The repo-root .env is the single source of configuration for every package;
// load it before anything reads process.env so `npm run start:dev -w @minne/api`
// works from any directory. Real environment variables still win, but a variable
// that is present yet EMPTY in the shell (common on hosted workspaces, e.g.
// OPENAI_API_KEY="") must not shadow the .env value — dotenv's default would.
const dotenvPath = join(__dirname, "..", "..", "..", ".env");
if (existsSync(dotenvPath)) {
  for (const [key, value] of Object.entries(parseDotenv(readFileSync(dotenvPath, "utf8")))) {
    if (process.env[key] === undefined || process.env[key] === "") process.env[key] = value;
  }
}

import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { HttpAdapterHost } from "@nestjs/core";
import { ExpressAdapter, type NestExpressApplication } from "@nestjs/platform-express";
import { getConnectionToken } from "@nestjs/sequelize";
import type { Sequelize } from "sequelize";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import type { Request, Response, NextFunction } from "express";
import { AppModule } from "./app.module";
import { ConfigService } from "./config/config.service";
import { runMigrations } from "./database/migrate";
import { MCP_RESOURCE_PATH } from "./mcp/mcp-resource";
import { OAuthProvider } from "./oauth/oauth-provider";
import { initSentry, sentryEnabled } from "./sentry/sentry";
import { SentryExceptionFilter } from "./sentry/sentry-exception.filter";
import { createSpaFallback } from "./spa-fallback";
import { setStaticHeaders } from "./static-headers";

/**
 * Correlates one request across logs and error events; the id is sent as a tag. A
 * client-supplied X-Request-Id is honoured only when it looks like an id.
 */
const REQUEST_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
function requestId(req: Request & { id?: string }, _res: Response, next: NextFunction) {
  const given = req.headers["x-request-id"];
  req.id = typeof given === "string" && REQUEST_ID_RE.test(given) ? given : randomUUID();
  next();
}

async function bootstrap() {
  const logger = new Logger("Bootstrap");
  // Pass the adapter explicitly: @nestjs/core is hoisted to the root while
  // platform-express can sit in packages/api/node_modules, and the default
  // driver's import() resolves from core's location, not the app's.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), {
    logger: process.env.NODE_ENV === "production" ? ["error", "warn", "log"] : ["error", "warn", "log", "debug"],
  });
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  initSentry(config);

  // Migrate before anything queries the schema: `app.init()` (in listen()) fires every
  // module's onModuleInit/onApplicationBootstrap, some of which read the database. A
  // dedicated advisory lock lets replicas boot together; a failure exits so the
  // orchestrator restarts rather than serving against a half-migrated schema.
  if (config.migrateOnStart) {
    try {
      await runMigrations(app.get<Sequelize>(getConnectionToken()), new Logger("Migrations"));
    } catch (error) {
      logger.error(`migrations failed; refusing to start: ${error instanceof Error ? error.stack : String(error)}`);
      process.exit(1);
    }
  }

  app.setGlobalPrefix("api");
  // Behind Caddy: trust X-Forwarded-* from the proxy so req.ip is the client and the
  // MCP SDK's rate limiter does not reject the header (ERR_ERL_UNEXPECTED_X_FORWARDED_FOR).
  app.set("trust proxy", config.trustProxy);
  app.use(cookieParser());
  app.use(requestId);

  // Captures unhandled faults and 5xx responses, then defers to Nest's default filter.
  // Only in the chain when a DSN is configured, so a plain install pays nothing.
  if (sentryEnabled()) app.useGlobalFilters(new SentryExceptionFilter(app.get(HttpAdapterHost).httpAdapter));

  // Production serves the built SPA from the same origin (the image copies
  // frontend/dist next to packages/). Dev uses the Vite server instead.
  const frontendPath = join(__dirname, "..", "..", "..", "frontend", "dist");
  if (config.isProduction) {
    app.useStaticAssets(frontendPath, { prefix: "/", index: false, maxAge: "1h", setHeaders: setStaticHeaders });
  }
  // Notes can be long; the default 100 kB JSON limit is too small for a full-text PUT.
  app.useBodyParser("json", { limit: "5mb" });

  // The Vite dev server proxies /api, so CORS only matters when the frontend is
  // served from another origin. Cookie auth means never a wildcard.
  app.enableCors({ origin: [config.frontendBaseUrl, config.apiOrigin], credentials: true });

  // OAuth 2.1 authorization server for MCP clients: RFC 8414 AS metadata, RFC 9728
  // protected-resource metadata (incl. the /api/mcp-suffixed variant), RFC 7591
  // dynamic client registration, /authorize, /token, /revoke. Must live at the
  // origin root (.well-known cannot be under /api) and be mounted before init().
  // SDK 1.30 reads MCP_DANGEROUSLY_ALLOW_INSECURE_ISSUER_URL when the router module
  // first loads, so set it before the dynamic import: http issuers are fine in dev.
  process.env.MCP_DANGEROUSLY_ALLOW_INSECURE_ISSUER_URL = config.isProduction ? "false" : "true";
  const { mcpAuthRouter } = await import("@modelcontextprotocol/sdk/server/auth/router.js");
  app.use(
    mcpAuthRouter({
      provider: app.get(OAuthProvider),
      issuerUrl: new URL(config.apiOrigin),
      resourceServerUrl: new URL(MCP_RESOURCE_PATH, config.apiOrigin),
      scopesSupported: [],
    }),
  );

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  if (!config.isProduction) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle("Minne API")
        .setVersion("0.1")
        .addCookieAuth("access_token")
        .addBearerAuth({ type: "http", scheme: "bearer", bearerFormat: "mn_…" }, "api-token")
        .build(),
    );
    SwaggerModule.setup("docs", app, document);
  }

  // Must sit ahead of Nest's router and 404 handler, hence before init().
  if (config.isProduction) app.use(createSpaFallback(frontendPath));

  await app.init();
  await app.listen(config.port);
  logger.log(
    `Minne API listening on http://localhost:${config.port} (${config.nodeEnv}, auth=${config.authProviders.join(",")})`,
  );
  logger.log(`Public origin: ${config.apiOrigin}; MCP endpoint: ${config.apiOrigin}${MCP_RESOURCE_PATH}`);
}

bootstrap();
