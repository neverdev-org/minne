import { IsArray, IsOptional, IsString, MaxLength } from "class-validator";

export class UpdateThreadDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  summary?: string;

  @IsOptional()
  @IsArray()
  decisions?: unknown[];
}
