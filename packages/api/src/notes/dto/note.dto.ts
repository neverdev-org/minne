import { IsArray, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateIf } from "class-validator";

export class CreateNoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @IsString()
  markdown: string;

  @IsOptional()
  @IsUUID()
  parentId?: string;

  @IsOptional()
  @IsUUID()
  thread?: string;
}

export class PatchNoteDto {
  @IsInt()
  @Min(1)
  version: number;

  /** Validated against core's PatchOp union in the service (zod). */
  @IsArray()
  ops: unknown[];

  @IsOptional()
  @IsUUID()
  thread?: string;
}

export class ReplaceNoteDto {
  @IsInt()
  @Min(1)
  version: number;

  @IsString()
  markdown: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;
}

export class MoveNoteDto {
  @ValidateIf((o) => o.parentId !== null)
  @IsUUID()
  parentId: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @IsOptional()
  @IsUUID()
  spaceId?: string;
}
