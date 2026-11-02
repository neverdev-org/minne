/** What a sign-in provider learned about the person, normalised across providers. */
export interface ExternalIdentity {
  provider: "github" | "oidc";
  /** "github.com" or the OIDC issuer URL. */
  issuer: string;
  /** Stable id at the provider (GitHub numeric id, OIDC `sub`). */
  providerId: string;
  /** Handle at the provider (GitHub login, OIDC preferred_username); used as the username. */
  login: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  email: string | null;
}

/** Thrown when the provider round trip fails for a reason the user cannot fix. */
export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface StartResult {
  url: string;
  /** PKCE verifier / nonce to remember until the callback (OIDC only). */
  codeVerifier?: string;
  nonce?: string;
}

export interface CallbackChecks {
  state: string;
  codeVerifier?: string;
  nonce?: string;
}

export interface SignInProvider {
  readonly id: "github" | "oidc";
  readonly name: string;
  /** Build the URL to send the browser to. `state` is our signed CSRF value. */
  start(state: string, redirectUri: string): Promise<StartResult>;
  /** Finish the round trip from the callback URL the browser came back on. */
  callback(callbackUrl: URL, redirectUri: string, checks: CallbackChecks): Promise<ExternalIdentity>;
}
