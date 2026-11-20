import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { SequelizeModule } from "@nestjs/sequelize";
import { ConfigModule } from "../config/config.module";
import { ConfigService } from "../config/config.service";
import { SpacesModule } from "../spaces/spaces.module";
import { ApiTokensModule } from "../api-tokens/api-tokens.module";
import { OnboardingModule } from "../onboarding/onboarding.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwtStrategy } from "./jwt.strategy";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { GithubProvider } from "./providers/github.provider";
import { OidcProvider } from "./providers/oidc.provider";
import { User } from "./user.model";
import { UserIdentity } from "./user-identity.model";
import { UsersController } from "./users.controller";
import { Invite, InviteUse } from "../invites/invite.model";

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    SequelizeModule.forFeature([User, UserIdentity, Invite, InviteUse]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        ({ secret: config.jwtSecret, signOptions: { expiresIn: config.jwtExpiresIn } }) as never,
    }),
    SpacesModule,
    ApiTokensModule,
    OnboardingModule,
  ],
  providers: [AuthService, JwtStrategy, JwtAuthGuard, GithubProvider, OidcProvider],
  controllers: [AuthController, UsersController],
  exports: [AuthService, JwtAuthGuard, SequelizeModule],
})
export class AuthModule {}
