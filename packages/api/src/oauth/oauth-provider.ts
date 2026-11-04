import { Injectable, Logger } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Sequelize } from "sequelize";
import { randomBytes, randomUUID } from "crypto";
import type { Request, Response } from "express";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import {
  InvalidGrantError,
  InvalidTokenError,
  UnsupportedGrantTypeError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { ApiToken, hashApiToken } from "../api-tokens/api-token.model";
import { TOKEN_PREFIX } from "../api-tokens/api-tokens.service";
import { AuthService } from "../auth/auth.service";
import { ConfigService } from "../config/config.service";
import { OAuthClient } from "./oauth-client.model";
import { OAuthAuthorizationCode, hashCode } from "./oauth-authorization-code.model";
import { OAuthAuthorizationRequest } from "./oauth-authorization-request.model";

/** Authorization requests (consent page) expire after 10 minutes. */
const AUTHORIZATION_REQUEST_TTL_MS = 10 * 60 * 1000;

/**
 * OAuth-issued tokens live for 30 days and there are no refresh tokens in v1:
 * an expired connector re-runs the browser consent flow.
 */
const ACCESS_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Backs the SDK's OAuth 2.1 authorization-server router with our own tables:
 * clients in `oauth_clients`, PKCE codes in `oauth_authorization_codes`, and
 * issued access tokens as ordinary `api_tokens` rows (kind "oauth") so the MCP
 * endpoint, the guard, and revocation all work unchanged.
 */
@Injectable()
export class OAuthProvider implements OAuthServerProvider {
  private readonly logger = new Logger(OAuthProvider.name);

  constructor(
    @InjectModel(OAuthClient) private readonly clientsModel: typeof OAuthClient,
    @InjectModel(OAuthAuthorizationCode) private readonly codesModel: typeof OAuthAuthorizationCode,
    @InjectModel(OAuthAuthorizationRequest) private readonly requestsModel: typeof OAuthAuthorizationRequest,
    @InjectModel(ApiToken) private readonly apiTokensModel: typeof ApiToken,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly configService: ConfigService,
    private readonly authService: AuthService
  ) {}

  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: async (clientId: string) => {
        const record = await this.clientsModel.findOne({ where: { clientId } });
        return record ? this.toClientInformation(record) : undefined;
      },
      registerClient: async (client: Omit<OAuthClientInformationFull, "client_id" | "client_id_issued_at">) => {
        // The SDK's registration handler generates the client_id and passes it along.
        const clientId = (client as Partial<OAuthClientInformationFull>).client_id ?? randomUUID();
        const record = await this.clientsModel.create({
          clientId,
          clientName: client.client_name ?? null,
          redirectUris: client.redirect_uris,
          tokenEndpointAuthMethod: client.token_endpoint_auth_method ?? "none",
        });
        this.logger.log(`OAuth client registered: ${clientId} (${client.client_name ?? "unnamed"})`);
        return this.toClientInformation(record);
      },
    };
  }

  /**
   * Persists the authorization request so the SPA consent page can fetch it and
   * the user can Allow / Deny. Session resolution matches the guard: cookie JWT,
   * and with the dev provider enabled the dev user (signed in on the spot). Otherwise
   * no session bounces to the sign-in page with the authorize URL as `returnTo`, and
   * the login flow brings the browser back here afterwards.
   */
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const req = res.req as Request;
    const user = (await this.authService.sessionUserFromRequest(req)) ?? (await this.authService.devAutoLogin(res));
    if (!user) {
      const authorizeUrl = `${this.configService.apiOrigin}${req.originalUrl}`;
      res.redirect(
        302,
        `${this.configService.frontendBaseUrl}/login?returnTo=${encodeURIComponent(authorizeUrl)}`
      );
      return;
    }

    const request = await this.requestsModel.create({
      clientId: client.client_id,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      state: params.state ?? null,
      scopes: params.scopes ?? [],
      userId: user.id,
      expiresAt: new Date(Date.now() + AUTHORIZATION_REQUEST_TTL_MS),
    });

    res.redirect(302, `${this.configService.frontendBaseUrl}/oauth/consent/${request.id}`);
  }

  async challengeForAuthorizationCode(_client: OAuthClientInformationFull, authorizationCode: string): Promise<string> {
    const record = await this.codesModel.findOne({ where: { codeHash: hashCode(authorizationCode) } });
    if (!record || record.usedAt) throw new InvalidGrantError("Invalid authorization code");
    if (record.expiresAt.getTime() < Date.now()) throw new InvalidGrantError("Authorization code has expired");
    return record.codeChallenge;
  }

  /**
   * Redeems a code for an `api_tokens` row. Single use is enforced by marking
   * `usedAt` inside the same transaction that mints the token (row lock), so a
   * concurrent replay fails with `invalid_grant`.
   */
  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
    _resource?: URL
  ): Promise<OAuthTokens> {
    const { plaintext, expiresAt } = await this.sequelize.transaction(async (t) => {
      const record = await this.codesModel.findOne({
        where: { codeHash: hashCode(authorizationCode) },
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!record || record.usedAt) {
        throw new InvalidGrantError("Authorization code is invalid or has already been redeemed");
      }
      if (record.expiresAt.getTime() < Date.now()) {
        throw new InvalidGrantError("Authorization code has expired");
      }
      if (record.clientId !== client.client_id) {
        throw new InvalidGrantError("Authorization code was issued to a different client");
      }
      if (redirectUri !== undefined && redirectUri !== record.redirectUri) {
        throw new InvalidGrantError("redirect_uri does not match the authorization request");
      }

      await record.update({ usedAt: new Date() }, { transaction: t });

      const token = `${TOKEN_PREFIX}oauth_${randomBytes(32).toString("base64url")}`;
      const expiry = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
      await this.apiTokensModel.create(
        {
          userId: record.userId,
          name: client.client_name ?? client.client_id,
          tokenHash: hashApiToken(token),
          kind: "oauth",
          clientId: client.client_id,
          clientName: client.client_name ?? null,
          expiresAt: expiry,
        },
        { transaction: t }
      );
      return { plaintext: token, expiresAt: expiry };
    });

    return {
      access_token: plaintext,
      token_type: "bearer",
      expires_in: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
    };
  }

  async exchangeRefreshToken(): Promise<OAuthTokens> {
    throw new UnsupportedGrantTypeError(
      "Refresh tokens are not supported — re-run the browser consent flow when the token expires"
    );
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const record = await this.apiTokensModel.findOne({ where: { tokenHash: hashApiToken(token), revokedAt: null } });
    if (!record) throw new InvalidTokenError("Invalid access token");
    if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
      throw new InvalidTokenError("Access token has expired");
    }
    const info: AuthInfo = { token, clientId: record.clientId ?? "", scopes: [] };
    if (record.expiresAt) info.expiresAt = Math.floor(record.expiresAt.getTime() / 1000);
    return info;
  }

  /** Revoking an unknown or already-revoked token is a no-op (RFC 7009 §2.2). */
  async revokeToken(_client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    const record = await this.apiTokensModel.findOne({ where: { tokenHash: hashApiToken(request.token) } });
    if (record && !record.revokedAt) await record.update({ revokedAt: new Date() });
  }

  private toClientInformation(record: OAuthClient): OAuthClientInformationFull {
    return {
      client_id: record.clientId,
      client_name: record.clientName ?? undefined,
      redirect_uris: record.redirectUris,
      token_endpoint_auth_method: record.tokenEndpointAuthMethod ?? "none",
    };
  }
}
