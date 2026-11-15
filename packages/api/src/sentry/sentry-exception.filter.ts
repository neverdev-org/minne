import { type ArgumentsHost, Catch, HttpStatus } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import type { Request, Response } from "express";
import type { AuthUser } from "../auth/auth-user";
import { Sentry, sentryEnabled } from "./sentry";

/**
 * Captures unhandled server faults and 5xx responses, then defers to Nest's
 * built-in filter so every existing HTTP response (including 4xx bodies) is
 * byte-for-byte unchanged. Registered only when Sentry is enabled, so with no
 * DSN there is no filter in the chain and no overhead.
 *
 * 4xx HttpExceptions are expected client outcomes (not found, stale version,
 * forbidden) and are deliberately not reported.
 */
@Catch()
export class SentryExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    if (sentryEnabled() && shouldCapture(exception)) {
      const status = httpStatus(exception);
      Sentry.withScope((scope) => {
        if (host.getType() === "http") {
          const req = host.switchToHttp().getRequest<Request & { id?: string; user?: AuthUser }>();
          scope.setTag("surface", "http");
          if (req.id) scope.setTag("request_id", req.id);
          scope.setContext("request", { method: req.method, route: routeOf(req), status });
          if (req.user?.id) scope.setUser({ id: req.user.id });
        }
        Sentry.captureException(exception);
      });
    }
    super.catch(exception, host);
  }
}

function shouldCapture(exception: unknown): boolean {
  return httpStatus(exception) >= HttpStatus.INTERNAL_SERVER_ERROR;
}

function httpStatus(exception: unknown): number {
  const res = exception as { getResponse?: () => unknown; getStatus?: () => number };
  if (typeof res?.getStatus === "function") {
    const s = res.getStatus();
    return typeof s === "number" ? s : HttpStatus.INTERNAL_SERVER_ERROR;
  }
  return HttpStatus.INTERNAL_SERVER_ERROR;
}

function routeOf(req: Request): string {
  const path = (req.route as { path?: string } | undefined)?.path;
  const url = req.originalUrl ?? req.url ?? "";
  if (path && path !== "/") {
    const base = url.slice(0, Math.max(0, url.length - (req.url?.split("?")[0]?.length ?? 0)));
    return `${base}${path}`;
  }
  return url.split("?")[0] ?? url;
}
