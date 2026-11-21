import {
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  Body,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { randomBytes } from "node:crypto";
import type { CookieOptions, Request, Response } from "express";
import { ConfigService } from "../config/config.service";
import { Public } from "../common/decorators/public.decorator";
import { normalizeWritingPreferences, WritingPreferencesDto } from "../common/dto/writing-preferences.dto";
import { SessionAuthOnly } from "../common/decorators/session-auth-only.decorator";
import { AccountDisabledError, AuthService, InviteRejectedError, NotAllowedError } from "./auth.service";
import type { AuthUser } from "./auth-user";
import { CurrentUser } from "./current-user.decorator";
import { SESSION_COOKIE } from "./jwt.strategy";
import {
  AUTH_STATE_COOKIE,
  AUTH_STATE_TTL_MS,
  AuthState,
  decodeSignedState,
  encodeSignedState,
  resolveReturnTo,
  safeEqual,
} from "./oauth-state";
import { type ExternalIdentity, ProviderError, SignInProvider, type StartResult } from "./providers/external-identity";
import { GithubProvider } from "./providers/github.provider";
import { OidcProvider } from "./providers/oidc.provider";

/**
 * Sign-in with external providers. Flow: `/auth/:provider/start` stores a signed
 * state cookie and redirects to the provider; `/auth/:provider/callback` checks
 * the state, exchanges the code, then either signs the user in (creating the
 * account if ALLOWED_USERS permits) or, for `link=1`, attaches the identity to
 * the already signed-in account. Errors land on the SPA as `?error=<code>`.
 */
@ApiTags("auth")
@Controller("auth")
export class AuthController {
  private readonly enabled: Record<string, SignInProvider>;

  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
    github: GithubProvider,
    oidc: OidcProvider,
  ) {
    const enabled = configService.authProviders;
    this.enabled = {};
    if (enabled.includes("github")) this.enabled.github = github;
    if (enabled.includes("oidc")) this.enabled.oidc = oidc;
  }

  @Get("me")
  async me(@CurrentUser() current: AuthUser) {
    const user = await this.authService.findById(current.id);
    return {
      id: current.id,
      username: user?.username ?? current.username,
      displayName: user?.displayName ?? null,
      avatarUrl: user?.avatarUrl ?? null,
      isAdmin: user?.isAdmin ?? false,
      writingPreferences: user?.writingPreferences ?? null,
      authProviders: this.configService.authProviders,
    };
  }

  /** Settings → Writing. Cookie session only: an API token (and so an MCP client) can never change it. */
  @SessionAuthOnly()
  @Put("me/writing-preferences")
  async setWritingPreferences(@Body() dto: WritingPreferencesDto, @CurrentUser() current: AuthUser) {
    const text = await this.authService.setWritingPreferences(
      current.id,
      normalizeWritingPreferences(dto.writingPreferences),
    );
    return { writingPreferences: text };
  }

  /** What the sign-in page offers. Public so the page can render before any session exists. */
  @Public()
  @Get("providers")
  providers() {
    return {
      dev: this.configService.devLoginEnabled,
      providers: Object.values(this.enabled).map((p) => ({ id: p.id, name: p.name })),
    };
  }

  @Public()
  @Post("logout")
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE);
    return { success: true };
  }

  @Public()
  @Get(":provider/start")
  async start(
    @Param("provider") providerId: string,
    @Query("returnTo") returnTo: string | undefined,
    @Query("link") link: string | undefined,
    @Query("invite") invite: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const provider = this.enabled[providerId];
    if (!provider) return this.fail(res, "unknown_provider", providerId);

    const state: AuthState = { provider: provider.id, state: randomBytes(24).toString("base64url") };
    if (typeof returnTo === "string" && returnTo) state.returnTo = returnTo;
    // Signing up through an invite link: the token rides in the signed state cookie and is checked at the callback.
    if (typeof invite === "string" && invite && link !== "1") state.invite = invite.slice(0, 64);
    if (link === "1") {
      // Linking only makes sense for someone who is already signed in.
      const session = await this.authService.sessionUserFromRequest(req);
      if (!session) return this.fail(res, "sign_in_first", providerId, true);
      state.linkUserId = session.id;
    }

    let started: StartResult;
    try {
      started = await provider.start(state.state, this.redirectUri(provider.id));
    } catch (err) {
      return this.fail(
        res,
        err instanceof ProviderError ? "provider_unavailable" : "provider_error",
        providerId,
        !!state.linkUserId,
      );
    }
    state.codeVerifier = started.codeVerifier;
    state.nonce = started.nonce;

    res.cookie(AUTH_STATE_COOKIE, encodeSignedState(state, this.configService.jwtSecret), this.stateCookieOptions());
    return res.redirect(302, started.url);
  }

  @Public()
  @Get(":provider/callback")
  async callback(@Param("provider") providerId: string, @Req() req: Request, @Res() res: Response) {
    const provider = this.enabled[providerId];
    if (!provider) return this.fail(res, "unknown_provider", providerId);

    const state = decodeSignedState<AuthState>(req.cookies?.[AUTH_STATE_COOKIE], this.configService.jwtSecret);
    res.clearCookie(AUTH_STATE_COOKIE, this.stateCookieOptions(true));
    const linking = !!state?.linkUserId;
    const returned = typeof req.query.state === "string" ? req.query.state : undefined;
    if (!state || state.provider !== provider.id || !safeEqual(state.state, returned)) {
      return this.fail(res, "invalid_state", providerId, linking);
    }

    const callbackUrl = new URL(req.originalUrl, this.configService.apiOrigin);
    let identity: ExternalIdentity;
    try {
      identity = await provider.callback(callbackUrl, this.redirectUri(provider.id), {
        state: state.state,
        codeVerifier: state.codeVerifier,
        nonce: state.nonce,
      });
    } catch (err) {
      const denied = typeof req.query.error === "string" && req.query.error === "access_denied";
      return this.fail(res, denied ? "access_denied" : "provider_error", providerId, linking);
    }

    if (state.linkUserId) {
      // The browser must still hold the same session that started the link.
      const session = await this.authService.sessionUserFromRequest(req);
      if (!session || session.id !== state.linkUserId) return this.fail(res, "session_changed", providerId, true);
      try {
        await this.authService.linkIdentity(session.id, identity);
      } catch (err) {
        if (err instanceof ConflictException) return this.fail(res, "already_linked", providerId, true);
        throw err;
      }
      return res.redirect(302, `${this.configService.frontendBaseUrl}/settings/account?linked=${provider.id}`);
    }

    try {
      const { user } = await this.authService.signInWithIdentity(identity, state.invite);
      this.authService.setSessionCookie(res, user);
    } catch (err) {
      if (err instanceof NotAllowedError) return this.fail(res, "not_allowed", providerId);
      if (err instanceof AccountDisabledError) return this.fail(res, "account_disabled", providerId);
      if (err instanceof InviteRejectedError)
        return this.fail(res, `invite_${err.reason}`, providerId, false, state.invite);
      throw err;
    }
    return res.redirect(302, resolveReturnTo(state.returnTo, this.configService));
  }

  /* ---------------- linked identities (settings) ---------------- */

  @SessionAuthOnly()
  @Get("identities")
  async identities(@CurrentUser() user: AuthUser) {
    const rows = await this.authService.listIdentities(user.id);
    return rows.map((r) => ({
      id: r.id,
      provider: r.provider,
      providerName: this.enabled[r.provider]?.name ?? (r.provider === "github" ? "GitHub" : r.issuer),
      issuer: r.issuer,
      login: r.login,
      email: r.email,
      createdAt: r.createdAt,
    }));
  }

  @SessionAuthOnly()
  @Delete("identities/:id")
  @HttpCode(204)
  async unlink(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    const removed = await this.authService.unlinkIdentity(user.id, id);
    if (!removed) throw new NotFoundException("Identity not found");
  }

  /* ---------------- helpers ---------------- */

  private redirectUri(providerId: string): string {
    return `${this.configService.apiOrigin}/api/auth/${providerId}/callback`;
  }

  private stateCookieOptions(clearing = false): CookieOptions {
    return {
      httpOnly: true,
      secure: this.configService.isProduction,
      sameSite: "lax",
      path: "/api/auth",
      ...(clearing ? {} : { maxAge: AUTH_STATE_TTL_MS }),
    };
  }

  private fail(res: Response, code: string, providerId: string, linking = false, invite?: string) {
    // A rejected invite goes back to its own page, which explains the reason.
    const page = linking ? "/settings/account" : invite ? `/invite/${encodeURIComponent(invite)}` : "/login";
    const url = new URL(page, `${this.configService.frontendBaseUrl}/`);
    url.searchParams.set("error", code);
    url.searchParams.set("provider", providerId);
    return res.redirect(302, url.toString());
  }
}
