import { IsBoolean } from "class-validator";

export class OAuthDecisionRequestDto {
  @IsBoolean()
  allow: boolean;
}

export interface OAuthRequestDto {
  id: string;
  clientName: string;
  redirectOrigin: string;
  scopes: string[];
  expiresAt: string;
}

export interface OAuthDecisionDto {
  /** Where the browser should navigate next (code or error query params). */
  redirectTo: string;
}
