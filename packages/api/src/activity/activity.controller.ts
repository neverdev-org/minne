import { Controller, Get, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth-user";
import type { ActivityService } from "./activity.service";

@ApiTags("activity")
@Controller("activity")
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  activity(
    @CurrentUser() user: AuthUser,
    @Query("space") space?: string,
    @Query("limit") limit?: string,
    @Query("before") before?: string,
  ) {
    return this.activityService.list(user, {
      spaceId: space || null,
      limit: limit ? Number(limit) : undefined,
      before: before || null,
    });
  }
}
