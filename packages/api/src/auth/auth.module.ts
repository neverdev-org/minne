import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { SequelizeModule } from "@nestjs/sequelize";
import { ConfigModule } from "../config/config.module";
import { ConfigService } from "../config/config.service";
import { SpacesModule } from "../spaces/spaces.module";
import { ApiTokensModule } from "../api-tokens/api-tokens.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwtStrategy } from "./jwt.strategy";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { User } from "./user.model";

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    SequelizeModule.forFeature([User]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        ({ secret: config.jwtSecret, signOptions: { expiresIn: config.jwtExpiresIn } }) as never,
    }),
    SpacesModule,
    ApiTokensModule,
  ],
  providers: [AuthService, JwtStrategy, JwtAuthGuard],
  controllers: [AuthController],
  exports: [AuthService, JwtAuthGuard, SequelizeModule],
})
export class AuthModule {}
