import type { NextFunction, Request, Response } from "express";
import { join } from "node:path";

/**
 * Serves the SPA's index.html for client-side routes in production.
 *
 * Two prefixes must escape it: `/api/*` belongs to Nest, and `/.well-known/*`
 * belongs to the OAuth router mounted ahead of this. An unrouted discovery probe
 * must 404, never answer 200 with HTML — that is how a broken MCP OAuth chain
 * hides. The OAuth endpoints at the origin root (/register, /authorize, /token,
 * /revoke) are mounted before this middleware, so they win by order.
 */
export function createSpaFallback(frontendPath: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    const path = typeof req.path === "string" ? req.path : "/";
    if (path.startsWith("/api") || path.startsWith("/.well-known/")) {
      next();
      return;
    }
    res.sendFile(join(frontendPath, "index.html"));
  };
}
