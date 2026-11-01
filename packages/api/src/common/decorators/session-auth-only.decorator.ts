import { SetMetadata } from "@nestjs/common";

export const SESSION_AUTH_ONLY_KEY = "sessionAuthOnly";

/**
 * Restrict a route to the cookie JWT session: API tokens (Bearer mn_…) are never
 * accepted, even when valid. Used on credential management and OAuth consent so a
 * leaked token cannot mint more credentials or approve new grants.
 */
export const SessionAuthOnly = () => SetMetadata(SESSION_AUTH_ONLY_KEY, true);
