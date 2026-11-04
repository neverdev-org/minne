import { Injectable, UnauthorizedException } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import type { Request } from "express";
import { ConfigService } from "../config/config.service";
import { AuthUser, WEB_CLIENT } from "./auth-user";
import { User } from "./user.model";

export interface JwtPayload {
  sub: string;
  username: string;
  iat?: number;
  exp?: number;
}

export const SESSION_COOKIE = "access_token";

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    @InjectModel(User) private readonly userModel: typeof User
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: Request) => request?.cookies?.[SESSION_COOKIE] ?? null,
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.jwtSecret,
    });
  }

  /** A deleted or disabled account loses its cookie session on the next request. */
  async validate(payload: JwtPayload): Promise<AuthUser> {
    const user = await this.userModel.findByPk(payload.sub, { attributes: ["id", "disabledAt"] });
    if (!user || user.disabledAt) throw new UnauthorizedException("Account disabled");
    return { id: payload.sub, username: payload.username, ...WEB_CLIENT };
  }
}
