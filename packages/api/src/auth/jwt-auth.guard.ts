import { type ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";
import { IS_PUBLIC_KEY } from "../common/decorators/public.decorator";
import { SESSION_AUTH_ONLY_KEY } from "../common/decorators/session-auth-only.decorator";
import { NO_AUTO_LOGIN_KEY } from "../common/decorators/no-auto-login.decorator";
import { type ApiTokensService, TOKEN_PREFIX } from "../api-tokens/api-tokens.service";
import type { AuthService } from "./auth.service";

/**
 * Global guard. Order: @Public() → Bearer mn_… API token (unless the route is
 * @SessionAuthOnly) → cookie JWT → with the dev provider enabled, auto sign-in of the dev user
 * (unless the route is @NoAutoLogin, e.g. the MCP endpoint).
 * An unknown/revoked bearer token falls through to cookie auth so token existence
 * is never revealed.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") {
  constructor(
    private readonly reflector: Reflector,
    private readonly apiTokensService: ApiTokensService,
    private readonly authService: AuthService,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest();
    const sessionAuthOnly = this.reflector.getAllAndOverride<boolean>(SESSION_AUTH_ONLY_KEY, targets);

    if (!sessionAuthOnly) {
      const authHeader = request.headers?.authorization;
      if (typeof authHeader === "string") {
        const [scheme, ...rest] = authHeader.split(" ");
        const value = rest.join(" ").trim();
        if (/^bearer$/i.test(scheme) && value.startsWith(TOKEN_PREFIX)) {
          const user = await this.apiTokensService.authenticate(value);
          if (user) {
            request.user = user;
            return true;
          }
        }
      }
    }

    try {
      return (await super.canActivate(context)) as boolean;
    } catch {
      const noAutoLogin = this.reflector.getAllAndOverride<boolean>(NO_AUTO_LOGIN_KEY, targets);
      const devUser = noAutoLogin ? null : await this.authService.devAutoLogin(http.getResponse());
      if (devUser) {
        request.user = devUser;
        return true;
      }
      throw new UnauthorizedException("Authentication required");
    }
  }
}
