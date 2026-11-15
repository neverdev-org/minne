/**
 * `ALLOWED_USERS` decides who may *create* an account without an invite, and the
 * people it names are instance admins (stored as `users.is_admin` on sign-in).
 * Existing users always sign in unless an admin disabled them. Entries are comma-separated `provider:value` pairs; `value` is matched
 * case-insensitively against the identity's id, login/username and email.
 * `provider:*` admits everyone from that provider and a lone `*` admits anyone.
 *
 *   ALLOWED_USERS=github:octocat,oidc:alice,oidc:alice@example.org
 */
export interface AllowEntry {
  provider: string;
  value: string;
}

export function parseAllowedUsers(raw: string | undefined): AllowEntry[] {
  if (!raw) return [];
  const entries: AllowEntry[] = [];
  for (const part of raw.split(",")) {
    const item = part.trim();
    if (!item) continue;
    if (item === "*") {
      entries.push({ provider: "*", value: "*" });
      continue;
    }
    const idx = item.indexOf(":");
    if (idx <= 0) continue; // a bare value without a provider is ignored, not treated as a wildcard
    entries.push({ provider: item.slice(0, idx).trim().toLowerCase(), value: item.slice(idx + 1).trim() });
  }
  return entries;
}

/**
 * Entries that name a person (no `*`). People matched by one of these are instance
 * admins; a wildcard admits sign-ups but never hands out admin.
 */
export function adminEntries(entries: AllowEntry[]): AllowEntry[] {
  return entries.filter((e) => e.provider !== "*" && e.value !== "*");
}

export function isAllowed(
  entries: AllowEntry[],
  identity: { provider: string; candidates: Array<string | null | undefined> },
): boolean {
  const provider = identity.provider.toLowerCase();
  const candidates = identity.candidates
    .filter((c): c is string => typeof c === "string" && c.length > 0)
    .map((c) => c.toLowerCase());
  return entries.some((e) => {
    if (e.provider !== "*" && e.provider !== provider) return false;
    if (e.value === "*") return true;
    return candidates.includes(e.value.toLowerCase());
  });
}
