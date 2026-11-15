import type { Response } from "express";
import { basename } from "node:path";

/** The logo files in frontend/public: favicons, home-screen and manifest icons. */
const ICON = /^(favicon\.(ico|svg)|apple-touch-icon\.png|icon(-[\w-]+)?\.(png|svg)|mark\.svg)$/;

/** Icons keep their names across releases, so long rather than immutable: a month. */
export const ICON_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Header overrides for the SPA's static files, keyed by file name. Anything not
 * listed keeps serve-static's defaults (its type lookup and the 1h maxAge).
 */
export function staticHeadersFor(filePath: string): Record<string, string> {
  const name = basename(filePath);
  if (name === "manifest.webmanifest") return { "Content-Type": "application/manifest+json; charset=utf-8" };
  if (ICON.test(name)) return { "Cache-Control": `public, max-age=${ICON_MAX_AGE_SECONDS}` };
  return {};
}

/** `setHeaders` for useStaticAssets: send leaves headers set here alone. */
export function setStaticHeaders(res: Response, filePath: string): void {
  for (const [key, value] of Object.entries(staticHeadersFor(filePath))) res.setHeader(key, value);
}
