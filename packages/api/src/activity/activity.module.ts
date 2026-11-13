import { Module } from "@nestjs/common";
import { SpacesModule } from "../spaces/spaces.module";
import { ActivityController } from "./activity.controller";
import { ActivityService } from "./activity.service";

@Module({
  imports: [SpacesModule],
  controllers: [ActivityController],
  providers: [ActivityService],
})
export class ActivityModule {}
