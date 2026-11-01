import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { SpacesModule } from "../spaces/spaces.module";
import { Thread } from "./thread.model";
import { ThreadNote } from "./thread-note.model";
import { ThreadsController } from "./threads.controller";
import { ThreadsService } from "./threads.service";

@Module({
  imports: [SequelizeModule.forFeature([Thread, ThreadNote]), SpacesModule],
  controllers: [ThreadsController],
  providers: [ThreadsService],
  exports: [ThreadsService, SequelizeModule],
})
export class ThreadsModule {}
