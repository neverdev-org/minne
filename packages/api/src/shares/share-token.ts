import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes, base64url: the only time the plaintext exists is in the URL. */
export function generateShareToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashShareToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isPlausibleShareToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{40,48}$/.test(token);
}
