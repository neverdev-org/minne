import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { SessionAuthOnly } from "../common/decorators/session-auth-only.decorator";
import type { AuthService } from "./auth.service";
import type { AuthUser } from "./auth-user";
import { CurrentUser } from "./current-user.decorator";
import type { User } from "./user.model";

/** Settings → Users. Admins only, cookie session only. */
@ApiTags("users")
@ApiCookieAuth("access_token")
@SessionAuthOnly()
@Controller("users")
export class UsersController {
  constructor(private readonly authService: AuthService) {}

  @Get()
  async list(@CurrentUser() current: AuthUser) {
    await this.authService.assertAdmin(current.id);
    const users = await this.authService.listUsers();
    return users.map((u) => this.toDto(u));
  }

  @Post(":id/disable")
  async disable(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() current: AuthUser) {
    await this.authService.assertAdmin(current.id);
    const user = await this.authService.disableUser(current.id, id);
    if (!user) throw new NotFoundException("User not found");
    return this.toDto(user);
  }

  @Post(":id/enable")
  async enable(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() current: AuthUser) {
    await this.authService.assertAdmin(current.id);
    const user = await this.authService.enableUser(current.id, id);
    if (!user) throw new NotFoundException("User not found");
    return this.toDto(user);
  }

  private toDto(u: User) {
    return {
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      avatarUrl: u.avatarUrl,
      authProvider: u.authProvider,
      isAdmin: u.isAdmin,
      disabledAt: u.disabledAt ? u.disabledAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
    };
  }
}
