import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import { Public } from "../common/decorators/public.decorator";
import type { CreateShareDto } from "./dto/create-share.dto";
import type { SharesService } from "./shares.service";

@ApiTags("shares")
@Controller()
export class SharesController {
  constructor(private readonly sharesService: SharesService) {}

  @Post("notes/:id/shares")
  create(@Param("id", ParseUUIDPipe) noteId: string, @Body() dto: CreateShareDto, @CurrentUser() user: AuthUser) {
    return this.sharesService.create(noteId, user, dto);
  }

  @Get("notes/:id/shares")
  list(@Param("id", ParseUUIDPipe) noteId: string, @CurrentUser() user: AuthUser) {
    return this.sharesService.list(noteId, user);
  }

  @Delete("shares/:id")
  @HttpCode(204)
  async revoke(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    await this.sharesService.revoke(id, user);
  }

  /** Public render payload; one-time links burn on the first successful read. */
  @Public()
  @Get("share/:token")
  resolve(@Param("token") token: string) {
    return this.sharesService.resolvePublic(token);
  }
}
