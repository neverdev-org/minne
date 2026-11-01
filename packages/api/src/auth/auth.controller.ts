import { Controller, Get, Post, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { ConfigService } from "../config/config.service";
import { Public } from "../common/decorators/public.decorator";
import { AuthService } from "./auth.service";
import type { AuthUser } from "./auth-user";
import { CurrentUser } from "./current-user.decorator";
import { SESSION_COOKIE } from "./jwt.strategy";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService
  ) {}

  @Get("me")
  async me(@CurrentUser() current: AuthUser) {
    const user = await this.authService.findById(current.id);
    return {
      id: current.id,
      username: user?.username ?? current.username,
      displayName: user?.displayName ?? null,
      avatarUrl: user?.avatarUrl ?? null,
      authMode: this.configService.authMode,
    };
  }

  @Public()
  @Post("logout")
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE);
    return { success: true };
  }
}
