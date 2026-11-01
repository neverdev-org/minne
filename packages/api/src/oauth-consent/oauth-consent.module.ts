import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { OAuthClient } from "../oauth/oauth-client.model";
import { OAuthAuthorizationCode } from "../oauth/oauth-authorization-code.model";
import { OAuthAuthorizationRequest } from "../oauth/oauth-authorization-request.model";
import { OAuthConsentController } from "./oauth-consent.controller";

@Module({
  imports: [SequelizeModule.forFeature([OAuthAuthorizationRequest, OAuthClient, OAuthAuthorizationCode])],
  controllers: [OAuthConsentController],
})
export class OAuthConsentModule {}
