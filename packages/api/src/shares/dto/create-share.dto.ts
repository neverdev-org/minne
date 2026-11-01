import { IsBoolean, IsInt, IsOptional, Max, Min } from "class-validator";

export class CreateShareDto {
  @IsOptional()
  @IsBoolean()
  oneTime?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24 * 365)
  expiresInHours?: number;
}
