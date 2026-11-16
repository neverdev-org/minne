import type { AuthProviderId } from "../config/config.service";

export interface ProviderGuardInput {
  providers: AuthProviderId[];
  isProduction: boolean;
  allowInsecureDevLogin: boolean;
}

export interface ProviderGuardResult {
  /** Fatal: the API must not start. */
  error?: string;
  warnings: string[];
}

/**
 * Start-up check for the sign-in configuration, kept pure so it is unit-testable.
 * The `dev` provider signs every visitor in as an admin, which is what you want on a
 * laptop and never on a reachable server, so production refuses it unless the operator
 * opts in explicitly. Credentials for github/oidc are checked by the caller.
 */
export function checkAuthProviders({
  providers,
  isProduction,
  allowInsecureDevLogin,
}: ProviderGuardInput): ProviderGuardResult {
  const warnings: string[] = [];
  if (providers.length === 0) {
    return {
      error: isProduction
        ? "AUTH_PROVIDERS is not set. Set it to github, oidc or github,oidc (dev signs everyone in as admin and is refused in production)."
        : "AUTH_PROVIDERS lists no known provider (expected a comma list of dev, github, oidc)",
      warnings,
    };
  }
  if (providers.includes("dev") && isProduction) {
    if (!allowInsecureDevLogin) {
      return {
        error:
          "AUTH_PROVIDERS includes dev with NODE_ENV=production: anyone who reaches this server would be signed in as admin. " +
          "Remove dev, or set ALLOW_INSECURE_DEV_LOGIN=true for a throwaway demo.",
        warnings,
      };
    }
    warnings.push("ALLOW_INSECURE_DEV_LOGIN is set: anyone who reaches this server is signed in as admin");
  }
  return { warnings };
}
