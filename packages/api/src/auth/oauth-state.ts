import { createHmac, timingSafeEqual } from "node:crypto";

/** A login round trip through GitHub / the OIDC issuer must finish within this window. */
export const AUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** Cookie that carries the signed state across the provider round trip. */
export const AUTH_STATE_COOKIE = "minne_auth_state";

/**
 * What we remember between `/auth/:provider/start` and `/auth/:provider/callback`.
 * It travels in an HttpOnly cookie signed with the JWT secret, so the callback can
 * trust it without a server-side session store. `state` is also sent to the
 * provider and must come back identical (CSRF binding).
 */
export interface AuthState {
  provider: string;
  state: string;
  /** PKCE verifier and OIDC nonce; only the OIDC provider sets them. */
  codeVerifier?: string;
  nonce?: string;
  /** Where to send the browser afterwards; validated again on the way out. */
  returnTo?: string;
  /** Set when a signed-in user is connecting another identity to their account. */
  linkUserId?: string;
  /** Invite token from `/invite/<token>`; lets an unknown identity create an account. */
  invite?: string;
}

const sign = (value: string, secret: string): string => createHmac("sha256", secret).update(value).digest("base64url");

export function encodeSignedState<T extends object>(payload: T, secret: string, now = Date.now()): string {
  const encoded = Buffer.from(JSON.stringify({ ...payload, ts: now }), "utf8").toString("base64url");
  return `${encoded}.${sign(encoded, secret)}`;
}

/** Returns the payload, or undefined when the signature is wrong or the state is older than the TTL. */
export function decodeSignedState<T extends object>(
  value: string | undefined,
  secret: string,
  now = Date.now(),
): (T & { ts: number }) | undefined {
  if (!value || typeof value !== "string") return undefined;
  const [encoded, signature] = value.split(".");
  if (!encoded || !signature) return undefined;

  const expected = Buffer.from(sign(encoded, secret), "utf8");
  const provided = Buffer.from(signature, "utf8");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return undefined;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T & { ts: number };
    if (typeof payload.ts !== "number" || !Number.isFinite(payload.ts)) return undefined;
    if (now - payload.ts > AUTH_STATE_TTL_MS || payload.ts > now + 60_000) return undefined;
    return payload;
  } catch {
    return undefined;
  }
}

/** Constant-time comparison of two short strings (state / nonce values). */
export function safeEqual(a: string | undefined, b: string | undefined): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Where to land after sign-in. Accepts a same-site path (`/notes/abc`) or an
 * absolute URL on one of our own origins — the MCP `/authorize` bounce sends the
 * latter, since the OAuth endpoints live at the API's origin root, not in the SPA.
 * Anything else falls back to the frontend: `returnTo` round-trips through the
 * provider and is attacker-supplied, so an unchecked value here is an open redirect.
 */
export function resolveReturnTo(
  returnTo: string | undefined,
  origins: { frontendBaseUrl: string; apiOrigin: string },
): string {
  const frontend = origins.frontendBaseUrl.replace(/\/+$/, "");
  if (!returnTo || typeof returnTo !== "string") return `${frontend}/`;
  // "/path" but not "//evil.example" (protocol-relative) or "/\evil".
  if (/^\/(?![/\\])/.test(returnTo)) return `${frontend}${returnTo}`;
  if (URL.canParse(returnTo)) {
    const origin = new URL(returnTo).origin;
    const allowed = [origins.apiOrigin, frontend].filter((u) => URL.canParse(u)).map((u) => new URL(u).origin);
    if (allowed.includes(origin)) return returnTo;
  }
  return `${frontend}/`;
}
