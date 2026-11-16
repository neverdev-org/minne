import { Injectable, Logger } from "@nestjs/common";
import type * as OpenIdClient from "openid-client";
import type { ConfigService } from "../../config/config.service";
import {
  type CallbackChecks,
  type ExternalIdentity,
  ProviderError,
  type SignInProvider,
  type StartResult,
} from "./external-identity";

type Configuration = OpenIdClient.Configuration;

/**
 * Generic OpenID Connect (authorization code + PKCE + nonce) via openid-client v6.
 * Written against Matrix Authentication Service, where `preferred_username` is the
 * Matrix localpart. openid-client is ESM-only, so it is loaded with a dynamic
 * import() to stay compatible with the CJS Nest build. Discovery runs once and
 * is retried on the next request if it failed (issuer down at boot).
 */
@Injectable()
export class OidcProvider implements SignInProvider {
  readonly id = "oidc" as const;
  private readonly logger = new Logger(OidcProvider.name);
  private configPromise?: Promise<Configuration>;

  constructor(private readonly configService: ConfigService) {}

  get name(): string {
    return this.configService.oidc.name;
  }

  private lib(): Promise<typeof OpenIdClient> {
    return import("openid-client");
  }

  private async config(): Promise<Configuration> {
    if (!this.configPromise) {
      this.configPromise = this.discover().catch((err) => {
        this.configPromise = undefined;
        throw err;
      });
    }
    return this.configPromise;
  }

  private async discover(): Promise<Configuration> {
    const { discovery, ClientSecretPost, allowInsecureRequests } = await this.lib();
    const { issuerUrl, clientId, clientSecret } = this.configService.oidc;
    const issuer = new URL(issuerUrl);
    // openid-client refuses plain http unless told otherwise; only allow it outside production
    // (a local issuer such as Dex in compose).
    const insecure = issuer.protocol === "http:" && !this.configService.isProduction;
    this.logger.log(`Discovering OIDC issuer ${issuer.href}${insecure ? " (insecure http allowed in dev)" : ""}`);
    try {
      return await discovery(
        issuer,
        clientId,
        { response_types: ["code"] },
        clientSecret ? ClientSecretPost(clientSecret) : undefined,
        insecure ? { execute: [allowInsecureRequests] } : undefined,
      );
    } catch (err) {
      this.logger.error(`OIDC discovery failed: ${err instanceof Error ? err.message : String(err)}`);
      throw new ProviderError("Could not reach the OpenID issuer");
    }
  }

  async start(state: string, redirectUri: string): Promise<StartResult> {
    const { buildAuthorizationUrl, randomPKCECodeVerifier, calculatePKCECodeChallenge, randomNonce } = await this.lib();
    const config = await this.config();
    const codeVerifier = randomPKCECodeVerifier();
    const nonce = randomNonce();
    const url = buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: this.configService.oidc.scopes,
      state,
      nonce,
      code_challenge: await calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: "S256",
    });
    return { url: url.toString(), codeVerifier, nonce };
  }

  async callback(callbackUrl: URL, _redirectUri: string, checks: CallbackChecks): Promise<ExternalIdentity> {
    const { authorizationCodeGrant, fetchUserInfo } = await this.lib();
    const config = await this.config();
    if (!checks.codeVerifier || !checks.nonce) throw new ProviderError("Missing PKCE verifier or nonce");

    let tokens: Awaited<ReturnType<typeof authorizationCodeGrant>>;
    try {
      tokens = await authorizationCodeGrant(config, callbackUrl, {
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        pkceCodeVerifier: checks.codeVerifier,
      });
    } catch (err) {
      this.logger.warn(`OIDC code exchange failed: ${err instanceof Error ? err.message : String(err)}`);
      throw new ProviderError("OpenID code exchange failed");
    }

    const idClaims = tokens.claims();
    if (!idClaims?.sub) throw new ProviderError("ID token without a subject");

    // Profile claims usually live at the userinfo endpoint rather than in the ID token.
    let info: Record<string, unknown> = {};
    try {
      info = (await fetchUserInfo(config, tokens.access_token, idClaims.sub)) as Record<string, unknown>;
    } catch (err) {
      this.logger.debug(
        `userinfo unavailable, using ID token claims only: ${err instanceof Error ? err.message : err}`,
      );
    }
    const claims: Record<string, unknown> = { ...idClaims, ...info };
    this.logger.debug(`OIDC claims for ${idClaims.sub}: ${Object.keys(claims).join(", ")}`);
    return identityFromClaims(claims, this.configService.oidc.issuerUrl, idClaims.sub);
  }
}

/**
 * Map OIDC claims (ID token merged with userinfo) to an identity. An address the issuer
 * says it has not verified is dropped, so it can neither unlock an email-locked invite
 * nor match an ALLOWED_USERS email entry. Issuers that omit `email_verified` are trusted.
 */
export function identityFromClaims(claims: Record<string, unknown>, issuer: string, sub: string): ExternalIdentity {
  const str = (k: string): string | null => (typeof claims[k] === "string" && claims[k] ? (claims[k] as string) : null);
  const unverified = claims.email_verified === false || claims.email_verified === "false";
  return {
    provider: "oidc",
    issuer,
    providerId: sub,
    login: str("preferred_username"),
    displayName: str("name") ?? str("preferred_username"),
    avatarUrl: str("picture"),
    email: unverified ? null : str("email"),
  };
}
