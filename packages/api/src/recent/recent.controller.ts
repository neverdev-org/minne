import { Controller, Get, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import type { NotesService } from "../notes/notes.service";
import type { ThreadsService } from "../threads/threads.service";

@ApiTags("recent")
@Controller("recent")
export class RecentController {
  constructor(
    private readonly threadsService: ThreadsService,
    private readonly notesService: NotesService,
  ) {}

  @Get()
  async recent(@CurrentUser() user: AuthUser, @Query("space") space?: string) {
    const spaceId = space || null;
    const [threads, notes] = await Promise.all([
      this.threadsService.list(user, { spaceId, limit: 20 }),
      this.notesService.recent(user, spaceId, 20),
    ]);
    return { threads, notes };
  }
}
