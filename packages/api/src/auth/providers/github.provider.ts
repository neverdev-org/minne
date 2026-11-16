import { Injectable, Logger } from "@nestjs/common";
import type { ConfigService } from "../../config/config.service";
import {
  type CallbackChecks,
  type ExternalIdentity,
  ProviderError,
  type SignInProvider,
  type StartResult,
} from "./external-identity";

const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const USER_URL = "https://api.github.com/user";
const EMAILS_URL = "https://api.github.com/user/emails";

/**
 * GitHub OAuth web flow with plain fetch: authorize → code → access token →
 * `/user`. Only `read:user` and `user:email` are requested; Minne never touches
 * repositories. The email is only used for the ALLOWED_USERS match and display.
 */
@Injectable()
export class GithubProvider implements SignInProvider {
  readonly id = "github" as const;
  readonly name = "GitHub";
  private readonly logger = new Logger(GithubProvider.name);

  constructor(private readonly configService: ConfigService) {}

  async start(state: string, redirectUri: string): Promise<StartResult> {
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set("client_id", this.configService.github.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("scope", "read:user user:email");
    url.searchParams.set("state", state);
    url.searchParams.set("allow_signup", "false");
    return { url: url.toString() };
  }

  async callback(callbackUrl: URL, redirectUri: string, _checks: CallbackChecks): Promise<ExternalIdentity> {
    const error = callbackUrl.searchParams.get("error");
    if (error) throw new ProviderError(`GitHub returned ${error}`);
    const code = callbackUrl.searchParams.get("code");
    if (!code) throw new ProviderError("GitHub callback without a code");

    const { clientId, clientSecret } = this.configService.github;
    const tokenRes = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
    });
    const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: string };
    if (!tokenRes.ok || !token.access_token) {
      this.logger.warn(`GitHub token exchange failed: ${tokenRes.status} ${token.error ?? ""}`);
      throw new ProviderError("GitHub token exchange failed");
    }

    const headers = {
      Authorization: `Bearer ${token.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "minne",
    };
    const userRes = await fetch(USER_URL, { headers });
    if (!userRes.ok) throw new ProviderError(`GitHub /user failed with ${userRes.status}`);
    const profile = (await userRes.json()) as {
      id: number;
      login: string;
      name?: string | null;
      avatar_url?: string | null;
      email?: string | null;
    };

    let email = profile.email ?? null;
    if (!email) {
      // Private emails are not on /user; the user:email scope exposes them here.
      const emailsRes = await fetch(EMAILS_URL, { headers });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
        email = emails.find((e) => e.primary && e.verified)?.email ?? emails.find((e) => e.verified)?.email ?? null;
      }
    }

    return {
      provider: "github",
      issuer: "github.com",
      providerId: String(profile.id),
      login: profile.login ?? null,
      displayName: profile.name ?? profile.login ?? null,
      avatarUrl: profile.avatar_url ?? null,
      email,
    };
  }
}
