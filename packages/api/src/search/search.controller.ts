import { Controller, Get, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import type { SearchService } from "./search.service";

@ApiTags("search")
@Controller("search")
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(
    @CurrentUser() user: AuthUser,
    @Query("q") q = "",
    @Query("space") space?: string,
    @Query("limit") limit?: string,
  ) {
    return this.searchService.search(user, { q, spaceId: space || null, limit: limit ? Number(limit) : undefined });
  }
}
