/**
 * `ALLOWED_USERS` decides who may *create* an account. Existing users always sign
 * in. Entries are comma-separated `provider:value` pairs; `value` is matched
 * case-insensitively against the identity's id, login/username and email.
 * `provider:*` admits everyone from that provider and a lone `*` admits anyone.
 *
 *   ALLOWED_USERS=github:joenas,oidc:jon,oidc:jon@example.org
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

export function isAllowed(
  entries: AllowEntry[],
  identity: { provider: string; candidates: Array<string | null | undefined> }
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
