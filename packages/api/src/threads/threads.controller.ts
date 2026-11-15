import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import type { MoveThreadNoteDto } from "./dto/move-thread-note.dto";
import type { UpdateThreadDto } from "./dto/update-thread.dto";
import type { ThreadsService } from "./threads.service";

@ApiTags("threads")
@Controller("threads")
export class ThreadsController {
  constructor(private readonly threadsService: ThreadsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query("space") space?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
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

  /** Move a note's thread entries to another thread, or out of this one (toThreadId null). */
  @Post(":id/notes/:noteId/move")
  @HttpCode(200)
  moveNote(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("noteId", ParseUUIDPipe) noteId: string,
    @Body() dto: MoveThreadNoteDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.threadsService.moveNote(user, id, noteId, dto.toThreadId ?? null);
  }

  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateThreadDto, @CurrentUser() user: AuthUser) {
    return this.threadsService.update(user, id, dto);
  }
}
