import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";

export class CreateApiTokenDto {
  @ApiProperty({ description: "Human-readable label for the token", example: "Claude Code" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;
}

export interface ApiTokenDto {
  id: string;
  name: string;
  kind: string;
  clientName: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreatedApiTokenDto {
  token: ApiTokenDto;
  /** Shown once and never retrievable again. */
  plaintext: string;
}
