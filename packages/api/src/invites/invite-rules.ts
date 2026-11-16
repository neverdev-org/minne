import { createHash, randomBytes } from "node:crypto";

/** Default lifetime of an invite when the admin does not pick one. */
export const DEFAULT_INVITE_DAYS = 7;

/** 32 random bytes (256 bits), base64url. The plaintext only ever exists in the URL. */
export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Cheap shape check so junk never reaches the database. */
export function isPlausibleInviteToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export type InviteStatus = "active" | "used" | "expired" | "revoked";

export interface InviteState {
  revokedAt: Date | null;
  expiresAt: Date;
  uses: number;
  maxUses: number;
  email: string | null;
}

/** Revoked wins over used, used over expired: the most informative reason first. */
export function inviteStatus(invite: InviteState, now = new Date()): InviteStatus {
  if (invite.revokedAt) return "revoked";
  if (invite.uses >= invite.maxUses) return "used";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

/** Why an invite cannot create this account; codes go to the SPA as `?error=invite_<code>`. */
export type InviteRejection = "revoked" | "used" | "expired" | "email_mismatch";

/**
 * Can this login redeem the invite? `email` is the address the provider reported.
 * An email-locked invite needs an exact (case-insensitive) match; a login without
 * an email cannot redeem it.
 */
export function checkInvite(
  invite: InviteState,
  login: { email: string | null },
  now = new Date(),
): InviteRejection | null {
  const status = inviteStatus(invite, now);
  if (status !== "active") return status;
  if (invite.email) {
    const want = invite.email.trim().toLowerCase();
    const got = (login.email ?? "").trim().toLowerCase();
    if (!got || got !== want) return "email_mismatch";
  }
  return null;
}

/**
 * Fixed-window counter per key (client IP) for the public invite lookup. In
 * memory: Minne runs as one process, and a restart only resets the window.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** True when the call is allowed (and counted). */
  take(key: string, now = Date.now()): boolean {
    if (this.hits.size > 10_000) this.sweep(now);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (entry.count >= this.limit) return false;
    entry.count++;
    return true;
  }

  private sweep(now: number): void {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
