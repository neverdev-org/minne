import { readFileSync } from "node:fs";

/**
 * Docker / Swarm secrets: a variable ending in `_FILE` names a file whose contents
 * stand in for the variable without the suffix (`DATABASE_URL_FILE` → `DATABASE_URL`).
 * The file always wins over a plain value. The result is a *copy*: file-backed
 * secrets are deliberately not written into `process.env`, so they do not reach
 * child processes, `/proc/<pid>/environ`, or anything that dumps the environment.
 */
export function resolveFileSecrets(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !key.endsWith("_FILE")) resolved[key] = value;
  }
  for (const [key, value] of Object.entries(env)) {
    if (!key.endsWith("_FILE") || !value) continue;
    const baseKey = key.slice(0, -5);
    try {
      resolved[baseKey] = readFileSync(value, "utf-8").trim();
    } catch (error) {
      throw new Error(`Failed to read secret file ${value} for ${baseKey}: ${error}`);
    }
  }
  return resolved;
}
