import { IsEmail, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export class CreateInviteDto {
  /** Free text for the admin, e.g. "for Anna". */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  /** Lock the invite to this email: the login must report the same address. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  expiresInDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxUses?: number;
}
