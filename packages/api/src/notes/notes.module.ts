import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { SpacesModule } from "../spaces/spaces.module";
import { ThreadsModule } from "../threads/threads.module";
import { EmbeddingsModule } from "../embeddings/embeddings.module";
import { Chunk } from "./chunk.model";
import { Note } from "./note.model";
import { NoteLink } from "./note-link.model";
import { NoteVersion } from "./note-version.model";
import { NotesController } from "./notes.controller";
import { NotesService } from "./notes.service";

@Module({
  imports: [
    SequelizeModule.forFeature([Note, NoteLink, NoteVersion, Chunk]),
    SpacesModule,
    ThreadsModule,
    EmbeddingsModule,
  ],
  controllers: [NotesController],
  providers: [NotesService],
  exports: [NotesService, SequelizeModule],
})
export class NotesModule {}
