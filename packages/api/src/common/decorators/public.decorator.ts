import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "isPublic";
/** Skip authentication entirely (health, public share links, logout). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
