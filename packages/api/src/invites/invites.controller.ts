import { Body, Controller, Get, HttpException, HttpStatus, Param, ParseUUIDPipe, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { AuthService } from "../auth/auth.service";
import type { AuthUser } from "../auth/auth-user";
import { CurrentUser } from "../auth/current-user.decorator";
import { Public } from "../common/decorators/public.decorator";
import { SessionAuthOnly } from "../common/decorators/session-auth-only.decorator";
import type { CreateInviteDto } from "./dto/create-invite.dto";
import { RateLimiter } from "./invite-rules";
import type { InvitesService } from "./invites.service";

/** Public lookups per client IP: plenty for a person, useless for guessing 256-bit tokens. */
const lookupLimiter = new RateLimiter(20, 60_000);

/**
 * Settings → Invites (admins, cookie session only) and the public lookup that
 * the `/invite/<token>` page uses. Redeeming happens in the sign-in callback.
 */
@ApiTags("invites")
@Controller("invites")
export class InvitesController {
  constructor(
    private readonly invitesService: InvitesService,
    private readonly authService: AuthService,
  ) {}

  @SessionAuthOnly()
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    await this.authService.assertAdmin(user.id);
    return this.invitesService.list();
  }

  @SessionAuthOnly()
  @Post()
  async create(@Body() dto: CreateInviteDto, @CurrentUser() user: AuthUser) {
    await this.authService.assertAdmin(user.id);
    return this.invitesService.create(user.id, dto);
  }

  @SessionAuthOnly()
  @Post(":id/revoke")
  async revoke(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.authService.assertAdmin(user.id);
    return this.invitesService.revoke(user.id, id);
  }

  @Public()
  @Get("lookup/:token")
  lookup(@Param("token") token: string, @Req() req: Request) {
    if (!lookupLimiter.take(req.ip ?? "unknown")) {
      throw new HttpException("Too many invite lookups, try again in a minute", HttpStatus.TOO_MANY_REQUESTS);
    }
    return this.invitesService.lookup(token);
  }
}
