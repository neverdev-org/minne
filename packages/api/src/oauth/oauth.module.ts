import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { ApiToken } from "../api-tokens/api-token.model";
import { AuthModule } from "../auth/auth.module";
import { ConfigModule } from "../config/config.module";
import { OAuthProvider } from "./oauth-provider";
import { OAuthClient } from "./oauth-client.model";
import { OAuthAuthorizationCode } from "./oauth-authorization-code.model";
import { OAuthAuthorizationRequest } from "./oauth-authorization-request.model";

@Module({
  imports: [
    SequelizeModule.forFeature([OAuthClient, OAuthAuthorizationCode, OAuthAuthorizationRequest, ApiToken]),
    ConfigModule,
    AuthModule,
  ],
  providers: [OAuthProvider],
  exports: [OAuthProvider],
})
export class OauthModule {}
