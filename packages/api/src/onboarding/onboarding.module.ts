import { Module } from "@nestjs/common";
import { NotesModule } from "../notes/notes.module";
import { SpacesModule } from "../spaces/spaces.module";
import { OnboardingService } from "./onboarding.service";

@Module({
  imports: [NotesModule, SpacesModule],
  providers: [OnboardingService],
  exports: [OnboardingService],
})
export class OnboardingModule {}
