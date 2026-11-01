import { SetMetadata } from "@nestjs/common";

export const NO_AUTO_LOGIN_KEY = "noAutoLogin";

/**
 * Opt a route out of the AUTH_MODE=dev auto sign-in. The MCP endpoint needs a
 * real 401 (with the resource-metadata pointer) so clients discover the OAuth
 * flow instead of silently acting as the dev user.
 */
export const NoAutoLogin = () => SetMetadata(NO_AUTO_LOGIN_KEY, true);
