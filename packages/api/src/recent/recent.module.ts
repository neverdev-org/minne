import { Module } from "@nestjs/common";
import { NotesModule } from "../notes/notes.module";
import { ThreadsModule } from "../threads/threads.module";
import { RecentController } from "./recent.controller";

@Module({
  imports: [NotesModule, ThreadsModule],
  controllers: [RecentController],
})
export class RecentModule {}
