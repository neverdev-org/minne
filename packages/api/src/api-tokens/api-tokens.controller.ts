import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { SessionAuthOnly } from "../common/decorators/session-auth-only.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import type { ApiTokensService } from "./api-tokens.service";
import type { CreateApiTokenDto } from "./dto/api-token.dto";

/**
 * Personal API tokens. Cookie-session only (@SessionAuthOnly): a token must never
 * be able to mint or revoke credentials.
 */
@ApiTags("tokens")
@ApiCookieAuth("access_token")
@SessionAuthOnly()
@Controller("tokens")
export class ApiTokensController {
  constructor(private readonly apiTokensService: ApiTokensService) {}

  @Post()
  @HttpCode(201)
  create(@Body() dto: CreateApiTokenDto, @CurrentUser() user: AuthUser) {
    return this.apiTokensService.create(user.id, dto.name);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.apiTokensService.list(user.id);
  }

  @Delete(":id")
  @HttpCode(204)
  async revoke(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    await this.apiTokensService.revoke(id, user.id);
  }
}
