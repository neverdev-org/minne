import { IsOptional, IsString, MaxLength } from "class-validator";

/** Cap per field (about 150 words); the web app shows a counter against the same number. */
export const WRITING_PREFERENCES_MAX = 1000;

/** PUT body for the user's and a space's writing preferences. Empty or null clears them. */
export class WritingPreferencesDto {
  @IsOptional()
  @IsString()
  @MaxLength(WRITING_PREFERENCES_MAX)
  writingPreferences?: string | null;
}

/** Trimmed text, or null when blank. */
export function normalizeWritingPreferences(text: string | null | undefined): string | null {
  const trimmed = (text ?? "").replace(/\r\n?/g, "\n").trim();
  return trimmed ? trimmed : null;
}
