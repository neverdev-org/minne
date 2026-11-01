import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import { UpdateThreadDto } from "./dto/update-thread.dto";
import { ThreadsService } from "./threads.service";

@ApiTags("threads")
@Controller("threads")
export class ThreadsController {
  constructor(private readonly threadsService: ThreadsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query("space") space?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string
  ) {
    return this.threadsService.list(user, {
      spaceId: space || null,
      limit: limit ? Number(limit) : undefined,
      cursor: cursor || null,
    });
  }

  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.threadsService.get(user, id);
  }

  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateThreadDto, @CurrentUser() user: AuthUser) {
    return this.threadsService.update(user, id, dto);
  }
}
