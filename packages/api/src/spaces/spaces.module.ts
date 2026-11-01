import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { Space } from "./space.model";
import { SpaceMember } from "./space-member.model";
import { SpacesController } from "./spaces.controller";
import { SpacesService } from "./spaces.service";

@Module({
  imports: [SequelizeModule.forFeature([Space, SpaceMember])],
  controllers: [SpacesController],
  providers: [SpacesService],
  exports: [SpacesService, SequelizeModule],
})
export class SpacesModule {}
