import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import { SessionAuthOnly } from "../common/decorators/session-auth-only.decorator";
import { normalizeWritingPreferences, WritingPreferencesDto } from "../common/dto/writing-preferences.dto";
import { CreateSpaceDto } from "./dto/create-space.dto";
import { SpacesService } from "./spaces.service";

@ApiTags("spaces")
@Controller("spaces")
export class SpacesController {
  constructor(private readonly spacesService: SpacesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.spacesService.list(user.id);
  }

  @Post()
  create(@Body() dto: CreateSpaceDto, @CurrentUser() user: AuthUser) {
    return this.spacesService.create(user.id, dto);
  }

  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.spacesService.get(id, user.id);
  }

  /** Space settings → writing preferences. Owner only, cookie session only: never an API token or MCP. */
  @SessionAuthOnly()
  @Put(":id/writing-preferences")
  setWritingPreferences(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: WritingPreferencesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.spacesService.setWritingPreferences(id, user.id, normalizeWritingPreferences(dto.writingPreferences));
  }
}
