import { IsOptional, IsUUID } from "class-validator";

export class MoveThreadNoteDto {
  /** Target thread; omit or null to just take the note out of this thread. */
  @IsOptional()
  @IsUUID()
  toThreadId?: string | null;
}
