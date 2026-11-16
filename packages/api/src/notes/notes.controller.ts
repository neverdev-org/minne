import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import type { CreateNoteDto, MoveNoteDto, PatchNoteDto, ReplaceNoteDto } from "./dto/note.dto";
import type { NotesService } from "./notes.service";

@ApiTags("notes")
@Controller()
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get("spaces/:id/notes")
  list(
    @Param("id", ParseUUIDPipe) spaceId: string,
    @CurrentUser() user: AuthUser,
    @Query("q") q?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
  ) {
    return this.notesService.list(spaceId, user, { q, limit: limit ? Number(limit) : undefined, cursor });
  }

  @Get("spaces/:id/tree")
  tree(@Param("id", ParseUUIDPipe) spaceId: string, @CurrentUser() user: AuthUser) {
    return this.notesService.tree(spaceId, user);
  }

  @Post("spaces/:id/notes")
  async create(@Param("id", ParseUUIDPipe) spaceId: string, @Body() dto: CreateNoteDto, @CurrentUser() user: AuthUser) {
    const { note } = await this.notesService.create(spaceId, user, dto);
    return this.notesService.toDto(note, user);
  }

  @Get("notes/:id")
  get(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.notesService.get(id, user);
  }

  @Patch("notes/:id")
  async patch(@Param("id", ParseUUIDPipe) id: string, @Body() dto: PatchNoteDto, @CurrentUser() user: AuthUser) {
    const { note } = await this.notesService.patch(id, user, dto);
    return this.notesService.toDto(note, user);
  }

  @Put("notes/:id")
  async replace(@Param("id", ParseUUIDPipe) id: string, @Body() dto: ReplaceNoteDto, @CurrentUser() user: AuthUser) {
    const { note } = await this.notesService.replace(id, user, dto);
    return this.notesService.toDto(note, user);
  }

  @Post("notes/:id/move")
  @HttpCode(200)
  async move(@Param("id", ParseUUIDPipe) id: string, @Body() dto: MoveNoteDto, @CurrentUser() user: AuthUser) {
    const result = await this.notesService.move(id, user, {
      parentId: dto.parentId,
      position: dto.position,
      targetSpaceId: dto.spaceId,
    });
    // MoveResult: the note plus moved ids, both space ids, collisions and warnings.
    return result;
  }

  @Delete("notes/:id")
  @HttpCode(204)
  async delete(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    await this.notesService.delete(id, user);
  }

  @Get("notes/:id/versions")
  versions(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.notesService.versions(id, user);
  }
}
