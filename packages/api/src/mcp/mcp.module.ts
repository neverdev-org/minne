import { Module } from "@nestjs/common";
import { ConfigModule } from "../config/config.module";
import { NotesModule } from "../notes/notes.module";
import { SearchModule } from "../search/search.module";
import { SpacesModule } from "../spaces/spaces.module";
import { ThreadsModule } from "../threads/threads.module";
import { McpController } from "./mcp.controller";

@Module({
  imports: [ConfigModule, NotesModule, SearchModule, SpacesModule, ThreadsModule],
  controllers: [McpController],
})
export class McpModule {}
