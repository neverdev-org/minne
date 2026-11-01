import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { ConfigModule } from "../config/config.module";
import { NotesModule } from "../notes/notes.module";
import { ShareLink } from "./share-link.model";
import { SharesController } from "./shares.controller";
import { SharesService } from "./shares.service";

@Module({
  imports: [SequelizeModule.forFeature([ShareLink]), NotesModule, ConfigModule],
  controllers: [SharesController],
  providers: [SharesService],
})
export class SharesModule {}
