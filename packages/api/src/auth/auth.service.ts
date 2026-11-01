import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectModel } from "@nestjs/sequelize";
import type { Request, Response } from "express";
import { ConfigService } from "../config/config.service";
import { SpacesService } from "../spaces/spaces.service";
import { AuthUser, WEB_CLIENT } from "./auth-user";
import { JwtPayload, SESSION_COOKIE } from "./jwt.strategy";
import { User } from "./user.model";

export const DEV_USERNAME = "dev";

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly spacesService: SpacesService,
    @InjectModel(User) private readonly userModel: typeof User
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.configService.authMode === "dev") {
      await this.ensureDevUser();
    }
  }

  /** The fixed AUTH_MODE=dev user, created (with its default space) on first boot. */
  async ensureDevUser(): Promise<User> {
    const existing = await this.userModel.findOne({ where: { username: DEV_USERNAME } });
    if (existing) return existing;
    const user = await this.createUser({
      username: DEV_USERNAME,
      displayName: "Dev User",
      authProvider: "dev",
      providerId: null,
    });
    this.logger.log(`Created dev user ${user.id}`);
    return user;
  }

  /** Every new user gets a default space ("Notes"); GitHub sign-in will reuse this. */
  async createUser(attrs: {
    username: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    authProvider: "dev" | "github";
    providerId: string | null;
  }): Promise<User> {
    const user = await this.userModel.create({
      username: attrs.username,
      displayName: attrs.displayName ?? null,
      avatarUrl: attrs.avatarUrl ?? null,
      authProvider: attrs.authProvider,
      providerId: attrs.providerId,
    });
    await this.spacesService.create(user.id, { name: "Notes" });
    return user;
  }

  async findById(id: string): Promise<User | null> {
    return this.userModel.findByPk(id);
  }

  generateToken(payload: JwtPayload): string {
    return this.jwtService.sign(payload as object, {
      secret: this.configService.jwtSecret,
      expiresIn: this.configService.jwtExpiresIn,
    } as never);
  }

  verifyToken(token: string): JwtPayload {
    return this.jwtService.verify<JwtPayload>(token, { secret: this.configService.jwtSecret });
  }

  /** Cookie-session user from a request, or null. Shared by the guard and the OAuth provider. */
  sessionUserFromRequest(req: Request | undefined): AuthUser | null {
    const token = req?.cookies?.[SESSION_COOKIE];
    if (!token || typeof token !== "string") return null;
    try {
      const payload = this.verifyToken(token);
      return { id: payload.sub, username: payload.username, ...WEB_CLIENT };
    } catch {
      return null;
    }
  }

  /**
   * AUTH_MODE=dev: no session means "sign in the dev user now". Sets the cookie on
   * the response so later requests authenticate like any other web session.
   */
  async devAutoLogin(res: Response | undefined): Promise<AuthUser | null> {
    if (this.configService.authMode !== "dev") return null;
    const user = await this.ensureDevUser();
    if (res && !res.headersSent) {
      this.setSessionCookie(res, user);
    }
    return { id: user.id, username: user.username, ...WEB_CLIENT };
  }

  setSessionCookie(res: Response, user: User): void {
    const token = this.generateToken({ sub: user.id, username: user.username });
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: this.configService.isProduction,
      sameSite: "lax",
      maxAge: this.sessionMaxAgeMs(),
    });
  }

  private sessionMaxAgeMs(): number {
    const match = this.configService.jwtExpiresIn.match(/^(\d+)([dhms])$/);
    if (!match) return 30 * 24 * 60 * 60 * 1000;
    const multipliers: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
    return parseInt(match[1], 10) * (multipliers[match[2]] ?? multipliers.d);
  }
}
