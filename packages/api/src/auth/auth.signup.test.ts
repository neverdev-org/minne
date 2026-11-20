import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AccountDisabledError, AuthService, InviteRejectedError, NotAllowedError } from "./auth.service";
import type { ExternalIdentity } from "./providers/external-identity";
import { generateInviteToken, hashInviteToken } from "../invites/invite-rules";

/** In-memory stand-ins for the Sequelize models AuthService touches. No database. */
function setup(opts: { allowedUsers?: string; invites?: Array<Record<string, unknown>> } = {}) {
  const users: any[] = [];
  const identities: any[] = [];
  const inviteUses: any[] = [];
  const tokens: any[] = [];
  const spaces: any[] = [];
  const queries: string[] = [];
  const row = (data: Record<string, unknown>) => {
    const r: any = { ...data };
    r.update = async (patch: Record<string, unknown>) => Object.assign(r, patch);
    return r;
  };
  const invites = (opts.invites ?? []).map((i) => row(i));

  const userModel = {
    findOne: async ({ where }: any) => users.find((u) => u.username === where.username) ?? null,
    findByPk: async (id: string) => users.find((u) => u.id === id) ?? null,
    count: async ({ where }: any) =>
      where.username
        ? users.filter((u) => u.username === where.username).length
        : users.filter((u) => u.authProvider !== "dev").length,
    create: async (attrs: any) => {
      const u = row({ id: `u${users.length + 1}`, disabledAt: null, ...attrs });
      users.push(u);
      return u;
    },
    findAll: async () => users,
  };
  const identityModel = {
    findOne: async ({ where }: any) => {
      const i = identities.find(
        (x) => x.provider === where.provider && x.issuer === where.issuer && x.providerId === where.providerId,
      );
      return i ? Object.assign(i, { user: users.find((u) => u.id === i.userId) }) : null;
    },
    create: async (attrs: any) => {
      const i = row(attrs);
      identities.push(i);
      return i;
    },
  };
  const inviteModel = {
    findOne: async ({ where }: any) => invites.find((i) => i.tokenHash === where.tokenHash) ?? null,
  };
  const inviteUseModel = { create: async (attrs: any) => inviteUses.push(attrs) };
  const apiTokenModel = {
    update: async (patch: any, { where }: any) => {
      for (const t of tokens) if (t.userId === where.userId && !t.revokedAt) Object.assign(t, patch);
    },
  };
  const sequelize = {
    transaction: async (fn: any) => fn({ LOCK: { UPDATE: "UPDATE" } }),
    query: async (sql: string) => queries.push(sql),
  };
  const spacesService = { create: async (ownerId: string, input: any) => spaces.push({ ownerId, ...input }) };
  const config = { allowedUsers: opts.allowedUsers ?? "" };
  const seeded: string[] = [];
  const onboarding = { seed: async (userId: string) => seeded.push(userId) };

  const service = new AuthService(
    {} as never,
    config as never,
    spacesService as never,
    userModel as never,
    identityModel as never,
    inviteModel as never,
    inviteUseModel as never,
    apiTokenModel as never,
    sequelize as never,
    onboarding as never,
  );
  return { service, users, identities, invites, inviteUses, tokens, spaces, queries, seeded };
}

const identity = (over: Partial<ExternalIdentity> = {}): ExternalIdentity => ({
  provider: "github",
  issuer: "github.com",
  providerId: "42",
  login: "anna",
  displayName: "Anna",
  avatarUrl: null,
  email: "anna@example.org",
  ...over,
});

const inviteRow = (token: string, over: Record<string, unknown> = {}) => ({
  id: "inv1",
  tokenHash: hashInviteToken(token),
  revokedAt: null,
  expiresAt: new Date(Date.now() + 86_400_000),
  uses: 0,
  maxUses: 1,
  email: null,
  ...over,
});

describe("sign-up", () => {
  it("refuses an unknown identity without ALLOWED_USERS or an invite", async () => {
    const { service, users } = setup();
    await assert.rejects(service.signInWithIdentity(identity()), NotAllowedError);
    assert.equal(users.length, 0);
  });

  it("makes people named on ALLOWED_USERS admins, also when they already exist", async () => {
    const { service, users } = setup({ allowedUsers: "github:anna" });
    const { user, created } = await service.signInWithIdentity(identity());
    assert.equal(created, true);
    assert.equal(user.isAdmin, true);
    user.isAdmin = false; // e.g. created before this change
    await service.signInWithIdentity(identity());
    assert.equal(users[0].isAdmin, true);
  });

  it("does not hand out admin through a wildcard entry once someone exists", async () => {
    const { service } = setup({ allowedUsers: "github:*" });
    await service.signInWithIdentity(identity({ providerId: "1", login: "first" }));
    const { user } = await service.signInWithIdentity(identity({ providerId: "2", login: "second" }));
    assert.equal(user.isAdmin, false);
  });

  it("creates the account and its default space with a valid invite, recording the use", async () => {
    const token = generateInviteToken();
    const { service, invites, inviteUses, spaces } = setup({ invites: [inviteRow(token)] });
    const { user, created } = await service.signInWithIdentity(identity(), token);
    assert.equal(created, true);
    assert.equal(user.isAdmin, false);
    assert.equal(invites[0].uses, 1);
    assert.deepEqual(
      inviteUses.map((u) => [u.inviteId, u.userId]),
      [["inv1", user.id]],
    );
    assert.deepEqual(
      spaces.map((s) => [s.ownerId, s.name]),
      [[user.id, "Notes"]],
    );
  });

  it("seeds the onboarding notes once, for new accounts only (invite or ALLOWED_USERS)", async () => {
    const token = generateInviteToken();
    const { service, seeded } = setup({ allowedUsers: "github:boss", invites: [inviteRow(token)] });
    const { user: invited } = await service.signInWithIdentity(identity(), token);
    const { user: boss } = await service.signInWithIdentity(identity({ providerId: "9", login: "boss" }));
    assert.deepEqual(seeded, [invited.id, boss.id]);
    await service.signInWithIdentity(identity());
    await service.signInWithIdentity(identity({ providerId: "9", login: "boss" }));
    assert.deepEqual(seeded, [invited.id, boss.id], "an existing account is never re-seeded");
  });

  it("fails a single-use invite the second time", async () => {
    const token = generateInviteToken();
    const { service, users } = setup({ invites: [inviteRow(token)] });
    await service.signInWithIdentity(identity(), token);
    await assert.rejects(
      service.signInWithIdentity(identity({ providerId: "99", login: "other" }), token),
      (e: unknown) => e instanceof InviteRejectedError && e.reason === "used",
    );
    assert.equal(users.length, 1);
  });

  it("rejects expired, revoked, unknown and malformed invites without creating anyone", async () => {
    const t1 = generateInviteToken();
    const t2 = generateInviteToken();
    const { service, users } = setup({
      invites: [
        inviteRow(t1, { expiresAt: new Date(Date.now() - 1000) }),
        inviteRow(t2, { id: "inv2", revokedAt: new Date() }),
      ],
    });
    const reason = (r: string) => (e: unknown) => e instanceof InviteRejectedError && e.reason === r;
    await assert.rejects(service.signInWithIdentity(identity(), t1), reason("expired"));
    await assert.rejects(service.signInWithIdentity(identity(), t2), reason("revoked"));
    await assert.rejects(service.signInWithIdentity(identity(), generateInviteToken()), reason("invalid"));
    await assert.rejects(service.signInWithIdentity(identity(), "nope"), reason("invalid"));
    assert.equal(users.length, 0);
  });

  it("enforces the email lock", async () => {
    const token = generateInviteToken();
    const { service, users } = setup({ invites: [inviteRow(token, { email: "anna@example.org" })] });
    await assert.rejects(
      service.signInWithIdentity(identity({ email: "jon@example.org" }), token),
      (e: unknown) => e instanceof InviteRejectedError && e.reason === "email_mismatch",
    );
    assert.equal(users.length, 0);
    const { created } = await service.signInWithIdentity(identity({ email: "ANNA@example.org" }), token);
    assert.equal(created, true);
  });

  it("does not consume an invite when the user is already on ALLOWED_USERS", async () => {
    const token = generateInviteToken();
    const { service, invites } = setup({ allowedUsers: "github:anna", invites: [inviteRow(token)] });
    await service.signInWithIdentity(identity(), token);
    assert.equal(invites[0].uses, 0);
  });
});

describe("disabled users", () => {
  it("cannot sign in, lose tokens and OAuth grants, and cannot disable themselves", async () => {
    const { service, users, tokens, queries } = setup({ allowedUsers: "github:admin,github:anna" });
    const { user: admin } = await service.signInWithIdentity(identity({ providerId: "1", login: "admin" }));
    const { user: anna } = await service.signInWithIdentity(identity());
    tokens.push({ userId: anna.id, revokedAt: null }, { userId: admin.id, revokedAt: null });

    await assert.rejects(service.disableUser(admin.id, admin.id));
    await service.disableUser(admin.id, anna.id);

    assert.ok(users.find((u) => u.id === anna.id).disabledAt);
    assert.ok(tokens[0].revokedAt, "the disabled user's tokens are revoked");
    assert.equal(tokens[1].revokedAt, null, "other users' tokens are untouched");
    assert.ok(queries.some((q) => q.includes("oauth_authorization_codes")));
    assert.equal(await service.isActive(anna.id), false);
    await assert.rejects(service.signInWithIdentity(identity()), AccountDisabledError);

    await service.enableUser(admin.id, anna.id);
    assert.equal(await service.isActive(anna.id), true);
  });

  it("lose their cookie session", async () => {
    const { service, users } = setup({ allowedUsers: "github:anna" });
    const { user } = await service.signInWithIdentity(identity());
    (service as any).verifyToken = () => ({ sub: user.id, username: user.username });
    const req = { cookies: { access_token: "jwt" } } as never;
    assert.equal((await service.sessionUserFromRequest(req))?.id, user.id);
    users[0].disabledAt = new Date();
    assert.equal(await service.sessionUserFromRequest(req), null);
  });

  it("only admins pass assertAdmin", async () => {
    const { service, users } = setup({ allowedUsers: "github:anna,github:*" });
    const { user: anna } = await service.signInWithIdentity(identity());
    const { user: bob } = await service.signInWithIdentity(identity({ providerId: "7", login: "bob" }));
    await service.assertAdmin(anna.id);
    await assert.rejects(service.assertAdmin(bob.id));
    users[0].disabledAt = new Date();
    await assert.rejects(service.assertAdmin(anna.id));
  });
});
