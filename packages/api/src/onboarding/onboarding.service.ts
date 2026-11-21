import { Injectable, Logger } from "@nestjs/common";
import { NotesService } from "../notes/notes.service";
import { SpacesService } from "../spaces/spaces.service";
import { findTemplatesDir, ONBOARDING_TEMPLATES, type OnboardingTemplate, readTemplate } from "./templates";

export const ONBOARDING_PROVENANCE = "system: onboarding";

/**
 * First-sign-in notes: *Start here* and *Example project* in the new account's default space.
 * Called once, when the account is created; these are ordinary notes afterwards, so deleting
 * them leaves nothing behind and nothing re-creates them.
 */
@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    private readonly notesService: NotesService,
    private readonly spacesService: SpacesService,
  ) {}

  /** Never throws: a missing template or a failed write must not block sign-up. */
  async seed(userId: string, templatesDir: string | null = findTemplatesDir()): Promise<number> {
    try {
      if (!templatesDir) {
        this.logger.warn("Onboarding templates not found; skipping onboarding notes");
        return 0;
      }
      const space = await this.spacesService.defaultSpace(userId);
      let created = 0;
      const write = async (t: OnboardingTemplate, parentId: string | null) => {
        const markdown = readTemplate(templatesDir, t.file);
        const note = await this.notesService.createSystemNote(
          space.id,
          userId,
          { markdown, parentId },
          ONBOARDING_PROVENANCE,
        );
        created += 1;
        for (const child of t.children ?? []) await write(child, note.id);
      };
      for (const t of ONBOARDING_TEMPLATES) await write(t, null);
      return created;
    } catch (err) {
      this.logger.error(
        `Onboarding notes for user ${userId} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    }
  }
}
