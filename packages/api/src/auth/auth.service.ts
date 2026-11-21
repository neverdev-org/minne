import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Logger,
  OnModuleInit,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Op, Sequelize } from "sequelize";
import type { Request, Response } from "express";
import { ConfigService } from "../config/config.service";
import { SpacesService } from "../spaces/spaces.service";
import { OnboardingService } from "../onboarding/onboarding.service";
import { AuthUser, WEB_CLIENT } from "./auth-user";
import { adminEntries, isAllowed, parseAllowedUsers } from "./allowlist";
import { checkAuthProviders } from "./provider-guard";
import { checkInvite, hashInviteToken, InviteRejection, isPlausibleInviteToken } from "../invites/invite-rules";
import { Invite, InviteUse } from "../invites/invite.model";
import { ApiToken } from "../api-tokens/api-token.model";
import { JwtPayload, SESSION_COOKIE } from "./jwt.strategy";
import type { ExternalIdentity } from "./providers/external-identity";
import { User } from "./user.model";
import { UserIdentity } from "./user-identity.model";

export const DEV_USERNAME = "dev";

/** Signing in with an identity that is not on ALLOWED_USERS and has no account yet. */
export class NotAllowedError extends ForbiddenException {
  constructor() {
    super("not_allowed");
  }
}

/** Signing up with an invite that cannot be redeemed (expired, revoked, used up, wrong email). */
export class InviteRejectedError extends ForbiddenException {
  constructor(readonly reason: InviteRejection | "invalid") {
    super(`invite_${reason}`);
  }
}

/** An admin disabled this account. */
export class AccountDisabledError extends ForbiddenException {
  constructor() {
    super("account_disabled");
  }
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly spacesService: SpacesService,
    @InjectModel(User) private readonly userModel: typeof User,
    @InjectModel(UserIdentity) private readonly identityModel: typeof UserIdentity,
    @InjectModel(Invite) private readonly inviteModel: typeof Invite,
    @InjectModel(InviteUse) private readonly inviteUseModel: typeof InviteUse,
    @InjectModel(ApiToken) private readonly apiTokenModel: typeof ApiToken,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly onboarding: OnboardingService,
  ) {}

  async onModuleInit(): Promise<void> {
    const providers = this.configService.authProviders;
    const guard = checkAuthProviders({
      providers,
      isProduction: this.configService.isProduction,
      allowInsecureDevLogin: this.configService.allowInsecureDevLogin,
    });
    if (guard.error) throw new Error(guard.error);
    for (const w of guard.warnings) this.logger.warn(w);
    if (
      providers.includes("github") &&
      (!this.configService.github.clientId || !this.configService.github.clientSecret)
    ) {
      throw new Error("AUTH_PROVIDERS includes github but GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET are not set");
    }
    if (providers.includes("oidc")) {
      const { issuerUrl, clientId } = this.configService.oidc;
      if (!issuerUrl || !clientId || !URL.canParse(issuerUrl)) {
        throw new Error("AUTH_PROVIDERS includes oidc but OIDC_ISSUER_URL / OIDC_CLIENT_ID are missing or invalid");
      }
    }
    if (this.configService.devLoginEnabled) await this.ensureDevUser();
    if (providers.some((p) => p !== "dev") && parseAllowedUsers(this.configService.allowedUsers).length === 0) {
      this.logger.warn("ALLOWED_USERS is empty: existing users can sign in, new accounts need an invite");
    }
  }

  /** The fixed dev user, created (with its default space) on first boot. */
  async ensureDevUser(): Promise<User> {
    const existing = await this.userModel.findOne({ where: { username: DEV_USERNAME } });
    if (existing) return existing;
    const user = await this.createUser({
      username: DEV_USERNAME,
      displayName: "Dev User",
      authProvider: "dev",
      providerId: null,
      isAdmin: true,
    });
    this.logger.log(`Created dev user ${user.id}`);
    await this.onboarding.seed(user.id);
    return user;
  }

  /** Every new user gets a default space ("Notes"). */
  async createUser(
    attrs: {
      username: string;
      displayName?: string | null;
      avatarUrl?: string | null;
      authProvider: string;
      providerId: string | null;
      isAdmin?: boolean;
    },
    transaction?: import("sequelize").Transaction,
  ): Promise<User> {
    const user = await this.userModel.create(
      {
        username: attrs.username,
        displayName: attrs.displayName ?? null,
        avatarUrl: attrs.avatarUrl ?? null,
        authProvider: attrs.authProvider,
        providerId: attrs.providerId,
        isAdmin: attrs.isAdmin ?? false,
      },
      { transaction },
    );
    await this.spacesService.create(user.id, { name: "Notes" }, transaction);
    return user;
  }

  async findById(id: string): Promise<User | null> {
    return this.userModel.findByPk(id);
  }

  /** `text` is already normalised (trimmed, null when blank). */
  async setWritingPreferences(userId: string, text: string | null): Promise<string | null> {
    const user = await this.userModel.findByPk(userId);
    if (!user) throw new NotFoundException("User not found");
    user.writingPreferences = text;
    await user.save();
    return user.writingPreferences;
  }

  /* ---------------- external identities ---------------- */

  private identityWhere(identity: ExternalIdentity) {
    return { provider: identity.provider, issuer: identity.issuer, providerId: identity.providerId };
  }

  /**
   * Sign-in: an identity we know maps to its user; an unknown one creates an
   * account if ALLOWED_USERS admits it or it carries a valid invite. People named
   * on ALLOWED_USERS are admins (the flag is stored, so the env var only
   * bootstraps). The first real (non-dev) account created via ALLOWED_USERS also
   * becomes admin. Profile fields are refreshed on every sign-in.
   */
  async signInWithIdentity(
    identity: ExternalIdentity,
    inviteToken?: string | null,
  ): Promise<{ user: User; created: boolean }> {
    const allowlist = parseAllowedUsers(this.configService.allowedUsers);
    const candidates = [identity.providerId, identity.login, identity.email];
    const match = { provider: identity.provider, candidates };
    const namedAdmin = isAllowed(adminEntries(allowlist), match);

    const existing = await this.identityModel.findOne({ where: this.identityWhere(identity), include: [User] });
    if (existing?.user) {
      if (existing.user.disabledAt) {
        this.logger.warn(`Sign-in refused for disabled user ${existing.user.username} (${existing.user.id})`);
        throw new AccountDisabledError();
      }
      await existing.update({ login: identity.login, email: identity.email });
      const promote = namedAdmin && !existing.user.isAdmin;
      await existing.user.update({
        displayName: identity.displayName ?? existing.user.displayName,
        avatarUrl: identity.avatarUrl ?? existing.user.avatarUrl,
        ...(promote ? { isAdmin: true } : {}),
      });
      if (promote)
        this.logger.log(`User ${existing.user.username} (${existing.user.id}) is on ALLOWED_USERS: now admin`);
      return { user: existing.user, created: false };
    }

    const viaAllowlist = isAllowed(allowlist, match);
    const token = viaAllowlist ? null : (inviteToken ?? null);
    if (!viaAllowlist && !token) {
      this.logger.warn(
        `Sign-in refused for ${identity.provider}:${identity.login ?? identity.providerId} (not in ALLOWED_USERS, no invite)`,
      );
      throw new NotAllowedError();
    }
    if (token && !isPlausibleInviteToken(token)) throw new InviteRejectedError("invalid");

    const { user, inviteId } = await this.sequelize.transaction(async (t) => {
      let invite: Invite | null = null;
      if (token) {
        // Row lock: two sign-ups racing for the last use of an invite cannot both win.
        invite = await this.inviteModel.findOne({
          where: { tokenHash: hashInviteToken(token) },
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (!invite) throw new InviteRejectedError("invalid");
        const rejection = checkInvite(invite, { email: identity.email });
        if (rejection) throw new InviteRejectedError(rejection);
      }
      const others = viaAllowlist
        ? await this.userModel.count({ where: { authProvider: { [Op.ne]: "dev" } }, transaction: t })
        : 1;
      const created = await this.createUser(
        {
          username: await this.uniqueUsername(identity.login ?? identity.email?.split("@")[0] ?? identity.provider, t),
          displayName: identity.displayName,
          avatarUrl: identity.avatarUrl,
          authProvider: identity.provider === "github" ? "github" : new URL(identity.issuer).host,
          providerId: identity.providerId,
          isAdmin: namedAdmin || others === 0,
        },
        t,
      );
      await this.identityModel.create(
        { userId: created.id, ...this.identityWhere(identity), login: identity.login, email: identity.email },
        { transaction: t },
      );
      if (invite) {
        await invite.update({ uses: invite.uses + 1 }, { transaction: t });
        await this.inviteUseModel.create(
          { inviteId: invite.id, userId: created.id, usedAt: new Date() },
          { transaction: t },
        );
      }
      return { user: created, inviteId: invite?.id ?? null };
    });
    const via = inviteId ? `invite ${inviteId}` : "ALLOWED_USERS";
    this.logger.log(
      `Created user ${user.username} (${user.id}) via ${identity.provider}, ${via}${user.isAdmin ? ", admin" : ""}`,
    );
    if (inviteId) this.logger.log(`Invite used: ${inviteId} by user ${user.id}`);
    // After the commit: the notes reference the new user and space. Only here, so never re-created.
    await this.onboarding.seed(user.id);
    return { user, created: true };
  }

  /* ---------------- admin: users ---------------- */

  async assertAdmin(userId: string): Promise<User> {
    const user = await this.findById(userId);
    if (!user?.isAdmin || user.disabledAt) throw new ForbiddenException("Only admins can do this");
    return user;
  }

  listUsers(): Promise<User[]> {
    return this.userModel.findAll({ order: [["createdAt", "ASC"]] });
  }

  /**
   * Disable an account: sign-in is refused, existing sessions stop working (the
   * JWT strategy checks the flag), and every API token — personal and
   * OAuth-issued — is revoked, along with unredeemed authorization codes.
   */
  async disableUser(actorId: string, userId: string): Promise<User | null> {
    if (actorId === userId) throw new ConflictException("You cannot disable your own account");
    const user = await this.findById(userId);
    if (!user) return null;
    if (user.disabledAt) return user;
    const now = new Date();
    await this.sequelize.transaction(async (t) => {
      await user.update({ disabledAt: now }, { transaction: t });
      await this.apiTokenModel.update({ revokedAt: now }, { where: { userId, revokedAt: null }, transaction: t });
      await this.sequelize.query(
        "UPDATE oauth_authorization_codes SET used_at = :now WHERE user_id = :userId AND used_at IS NULL",
        { replacements: { now, userId }, transaction: t },
      );
    });
    this.logger.log(`User disabled: ${user.username} (${user.id}) by ${actorId}; tokens and OAuth grants revoked`);
    return user;
  }

  /** Re-enable a disabled account. Revoked tokens stay revoked. */
  async enableUser(actorId: string, userId: string): Promise<User | null> {
    const user = await this.findById(userId);
    if (!user) return null;
    if (user.disabledAt) {
      await user.update({ disabledAt: null });
      this.logger.log(`User enabled: ${user.username} (${user.id}) by ${actorId}`);
    }
    return user;
  }

  /** True when the account exists and is not disabled (checked on every cookie-session request). */
  async isActive(userId: string): Promise<boolean> {
    const user = await this.userModel.findByPk(userId, { attributes: ["id", "disabledAt"] });
    return !!user && !user.disabledAt;
  }

  /** Attach another provider's identity to an existing, signed-in account. */
  async linkIdentity(userId: string, identity: ExternalIdentity): Promise<UserIdentity> {
    const existing = await this.identityModel.findOne({ where: this.identityWhere(identity) });
    if (existing) {
      if (existing.userId === userId) return existing;
      throw new ConflictException("already_linked");
    }
    const row = await this.identityModel.create({
      userId,
      ...this.identityWhere(identity),
      login: identity.login,
      email: identity.email,
    });
    this.logger.log(`Linked ${identity.provider}:${identity.login ?? identity.providerId} to user ${userId}`);
    return row;
  }

  listIdentities(userId: string): Promise<UserIdentity[]> {
    return this.identityModel.findAll({ where: { userId }, order: [["createdAt", "ASC"]] });
  }

  /**
   * Remove a linked identity. The last one stays unless the account is the dev
   * user, which does not need an external login to get back in.
   */
  async unlinkIdentity(userId: string, identityId: string): Promise<boolean> {
    const rows = await this.listIdentities(userId);
    const target = rows.find((r) => r.id === identityId);
    if (!target) return false;
    if (rows.length === 1) {
      const user = await this.findById(userId);
      if (user?.authProvider !== "dev") throw new ConflictException("last_identity");
    }
    await target.destroy();
    return true;
  }

  /** `login`, then `login-2`, `login-3`, … within the characters usernames allow. */
  private async uniqueUsername(base: string, transaction: import("sequelize").Transaction): Promise<string> {
    const clean =
      base
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "user";
    for (let n = 1; n < 1000; n++) {
      const candidate = n === 1 ? clean : `${clean}-${n}`;
      const taken = await this.userModel.count({ where: { username: candidate }, transaction });
      if (!taken) return candidate;
    }
    throw new Error("Could not find a free username");
  }

  /* ---------------- sessions ---------------- */

  generateToken(payload: JwtPayload): string {
    return this.jwtService.sign(
      payload as object,
      {
        secret: this.configService.jwtSecret,
        expiresIn: this.configService.jwtExpiresIn,
      } as never,
    );
  }

  verifyToken(token: string): JwtPayload {
    return this.jwtService.verify<JwtPayload>(token, { secret: this.configService.jwtSecret });
  }

  /** Cookie-session user from a request, or null. Shared by the guard and the OAuth provider. */
  async sessionUserFromRequest(req: Request | undefined): Promise<AuthUser | null> {
    const token = req?.cookies?.[SESSION_COOKIE];
    if (!token || typeof token !== "string") return null;
    let payload: JwtPayload;
    try {
      payload = this.verifyToken(token);
    } catch {
      return null;
    }
    if (!(await this.isActive(payload.sub))) return null;
    return { id: payload.sub, username: payload.username, ...WEB_CLIENT };
  }

  /**
   * With the dev provider enabled, no session means "sign in the dev user now".
   * Sets the cookie on the response so later requests authenticate like any other
   * web session.
   */
  async devAutoLogin(res: Response | undefined): Promise<AuthUser | null> {
    if (!this.configService.devLoginEnabled) return null;
    const user = await this.ensureDevUser();
    if (user.disabledAt) return null;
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
