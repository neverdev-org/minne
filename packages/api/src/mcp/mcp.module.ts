import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ConfigModule } from "../config/config.module";
import { NotesModule } from "../notes/notes.module";
import { SearchModule } from "../search/search.module";
import { SpacesModule } from "../spaces/spaces.module";
import { ThreadsModule } from "../threads/threads.module";
import { McpController } from "./mcp.controller";

@Module({
  imports: [AuthModule, ConfigModule, NotesModule, SearchModule, SpacesModule, ThreadsModule],
  controllers: [McpController],
})
export class McpModule {}
