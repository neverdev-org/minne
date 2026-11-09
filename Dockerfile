# Multi-stage build: one image serves the API, the MCP endpoint and the built SPA.
# Node 24+ is required: the CommonJS Nest build loads the ESM @minne/core via require(esm).

# Stage 1: build everything from the workspace root (core → api → frontend).
# --platform=$BUILDPLATFORM: the output is plain JavaScript, so compile natively on the
# build machine even for a cross-platform image; only stage 2 runs under emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/api/package.json packages/api/
COPY frontend/package.json frontend/
RUN npm ci

COPY packages/core/ packages/core/
COPY packages/api/ packages/api/
COPY frontend/ frontend/
# Error tracking is off unless a DSN is passed in; the frontend bundle bakes these at
# build time (empty DSN => the SDK never initialises). Web error events carry the same
# release as the server: APP_VERSION (the image tag), unless VITE_SENTRY_RELEASE overrides it.
ARG APP_VERSION=dev
ARG VITE_SENTRY_DSN=
ARG VITE_SENTRY_ENVIRONMENT=production
ARG VITE_SENTRY_RELEASE=${APP_VERSION}
RUN VITE_SENTRY_DSN="$VITE_SENTRY_DSN" \
    VITE_SENTRY_ENVIRONMENT="$VITE_SENTRY_ENVIRONMENT" \
    VITE_SENTRY_RELEASE="$VITE_SENTRY_RELEASE" \
    npm run build -w @minne/core \
 && npm run build -w @minne/api \
 && npm run build -w @minne/web

# Stage 2: production runtime with only the API's production dependencies.
FROM node:24-alpine AS production
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/api/package.json packages/api/
# --workspace limits the install to the API and the workspaces it depends on (core);
# the frontend's React/Recharts/Mermaid never reach the runtime image.
RUN npm ci --omit=dev --workspace=@minne/api && npm cache clean --force

COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/packages/api/dist ./packages/api/dist
COPY --from=builder /app/frontend/dist ./frontend/dist
# sequelize-cli (a prod dependency of the API) needs the JS migrations and its config.
COPY packages/api/src/database/migrations ./packages/api/src/database/migrations
COPY packages/api/src/database/config.js ./packages/api/src/database/config.js
COPY packages/api/.sequelizerc ./packages/api/.sequelizerc

RUN addgroup -g 1001 -S nodejs && adduser -S nestjs -u 1001 && chown -R nestjs:nodejs /app
USER nestjs

ENV NODE_ENV=production
ENV PORT=4300
EXPOSE 4300

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://localhost:4300/api/health >/dev/null || exit 1

CMD ["node", "packages/api/dist/main.js"]
