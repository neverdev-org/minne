import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import type { CreateSpaceDto } from "./dto/create-space.dto";
import type { SpacesService } from "./spaces.service";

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
}
