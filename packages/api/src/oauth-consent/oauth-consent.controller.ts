import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { InjectModel } from "@nestjs/sequelize";
import { randomBytes } from "node:crypto";
import { Op } from "sequelize";
import { redirectUriMatches } from "@modelcontextprotocol/sdk/server/auth/handlers/authorize.js";
import { SessionAuthOnly } from "../common/decorators/session-auth-only.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import { OAuthAuthorizationRequest } from "../oauth/oauth-authorization-request.model";
import { OAuthClient } from "../oauth/oauth-client.model";
import { OAuthAuthorizationCode, hashCode } from "../oauth/oauth-authorization-code.model";
import type { OAuthDecisionDto, OAuthDecisionRequestDto, OAuthRequestDto } from "./dto/oauth-consent.dto";

/** Authorization codes are single-use and short-lived. */
const CODE_TTL_MS = 10 * 60 * 1000;

/**
 * Session-only consent endpoints: the SPA fetches the authorization request and
 * posts the user's Allow / Deny decision.
 */
@ApiTags("oauth")
@SessionAuthOnly()
@Controller("oauth/requests")
export class OAuthConsentController {
  constructor(
    @InjectModel(OAuthAuthorizationRequest) private readonly requestsModel: typeof OAuthAuthorizationRequest,
    @InjectModel(OAuthClient) private readonly clientsModel: typeof OAuthClient,
    @InjectModel(OAuthAuthorizationCode) private readonly codesModel: typeof OAuthAuthorizationCode,
  ) {}

  @Get(":id")
  async getRequest(@Param("id", ParseUUIDPipe) id: string): Promise<OAuthRequestDto> {
    const request = await this.requestsModel.findOne({
      where: { id, decidedAt: null, expiresAt: { [Op.gt]: new Date() } },
    });
    if (!request) throw new ForbiddenException("Authorization request not found or expired");

    const client = await this.clientsModel.findOne({
      where: { clientId: request.clientId },
      attributes: ["clientName"],
    });

    let redirectOrigin = "unknown";
    try {
      redirectOrigin = new URL(request.redirectUri).origin;
    } catch {
      // keep "unknown"
    }

    return {
      id: request.id,
      clientName: client?.clientName ?? request.clientId,
      redirectOrigin,
      scopes: request.scopes,
      expiresAt: request.expiresAt.toISOString(),
    };
  }

  @Post(":id/decision")
  @HttpCode(200)
  async submitDecision(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() decision: OAuthDecisionRequestDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OAuthDecisionDto> {
    // Expiry is filtered here too: this endpoint can be posted to directly.
    const request = await this.requestsModel.findOne({
      where: { id, expiresAt: { [Op.gt]: new Date() }, [Op.or]: [{ decidedAt: null }, { userId: user.id }] },
    });
    if (!request) throw new ForbiddenException("Authorization request not found or expired");
    if (request.decidedAt) throw new ConflictException("This request has already been decided");
    if (request.userId !== user.id) throw new UnauthorizedException("This request does not belong to you");

    await request.update({ decidedAt: new Date() });

    const client = await this.clientsModel.findOne({ where: { clientId: request.clientId } });
    if (!client) throw new ForbiddenException("Associated client not found");

    if (
      !request.redirectUri ||
      !URL.canParse(request.redirectUri) ||
      !client.redirectUris.some((registered: string) => redirectUriMatches(request.redirectUri, registered))
    ) {
      throw new ForbiddenException("Invalid redirect_uri");
    }

    const target = new URL(request.redirectUri);
    if (!decision.allow) {
      target.searchParams.set("error", "access_denied");
      if (request.state) target.searchParams.set("state", request.state);
      return { redirectTo: target.href };
    }

    const code = randomBytes(32).toString("base64url");
    await this.codesModel.create({
      codeHash: hashCode(code),
      clientId: client.clientId,
      userId: request.userId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scopes: request.scopes,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });

    target.searchParams.set("code", code);
    if (request.state) target.searchParams.set("state", request.state);
    return { redirectTo: target.href };
  }
}
