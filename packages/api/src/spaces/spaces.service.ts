import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Op, QueryTypes, Sequelize, Transaction } from "sequelize";
import { Space } from "./space.model";
import { SpaceMember, SpaceRole } from "./space-member.model";

export interface SpaceDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  ownerId: string;
  role: SpaceRole;
  /** Only filled in for the owner (the only one who can edit it); null otherwise. */
  writingPreferences: string | null;
  createdAt: string;
}

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "space";
}

/**
 * Access is membership-based: the owner (who always has a space_members row) or
 * any other member. Every note/thread/search query goes through
 * `accessibleSpaceIds` or `assertAccess`, so nothing leaks across users.
 */
@Injectable()
export class SpacesService {
  constructor(
    @InjectModel(Space) private readonly spaces: typeof Space,
    @InjectModel(SpaceMember) private readonly members: typeof SpaceMember,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  /** `outer`: run inside a caller's transaction (user creation makes the default space in the same one). */
  async create(
    ownerId: string,
    input: { name: string; description?: string | null },
    outer?: Transaction,
  ): Promise<SpaceDto> {
    const base = slugify(input.name);
    return this.sequelize.transaction({ transaction: outer }, async (transaction) => {
      const taken = await this.spaces.findAll({
        where: { ownerId, slug: { [Op.or]: [base, { [Op.like]: `${base}-%` }] } },
        attributes: ["slug"],
        transaction,
      });
      const used = new Set(taken.map((s) => s.slug));
      let slug = base;
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;

      const space = await this.spaces.create(
        { ownerId, name: input.name.trim(), slug, description: input.description ?? null },
        { transaction },
      );
      await this.members.create({ spaceId: space.id, userId: ownerId, role: "owner" }, { transaction });
      return this.toDto(space, "owner");
    });
  }

  async list(userId: string): Promise<SpaceDto[]> {
    const memberships = await this.members.findAll({ where: { userId } });
    const roles = new Map(memberships.map((m) => [m.spaceId, m.role]));
    const spaces = await this.spaces.findAll({
      where: { [Op.or]: [{ ownerId: userId }, { id: { [Op.in]: [...roles.keys()] } }] },
      order: [["createdAt", "ASC"]],
    });
    return spaces.map((s) => this.toDto(s, s.ownerId === userId ? "owner" : (roles.get(s.id) ?? "viewer")));
  }

  async accessibleSpaceIds(userId: string): Promise<string[]> {
    const rows = (await this.sequelize.query(
      `SELECT id FROM spaces WHERE owner_id = :userId
       UNION SELECT space_id AS id FROM space_members WHERE user_id = :userId`,
      { type: QueryTypes.SELECT, replacements: { userId } },
    )) as { id: string }[];
    return rows.map((r) => r.id);
  }

  /** Space by id, without an access check (callers check the role). */
  async findById(spaceId: string): Promise<Space | null> {
    return this.spaces.findByPk(spaceId);
  }

  /** Role of the user in the space, or null when not a member. */
  async roleIn(spaceId: string, userId: string): Promise<SpaceRole | null> {
    const space = await this.spaces.findByPk(spaceId, { attributes: ["id", "ownerId"] });
    if (!space) return null;
    if (space.ownerId === userId) return "owner";
    const m = await this.members.findOne({ where: { spaceId, userId } });
    return m ? m.role : null;
  }

  /** 404 for unknown or inaccessible spaces (existence is not revealed), 403 for viewers on writes. */
  async assertAccess(spaceId: string, userId: string, write = false): Promise<Space> {
    const space = await this.spaces.findByPk(spaceId);
    const role = space ? await this.roleIn(spaceId, userId) : null;
    if (!space || !role) throw new NotFoundException(`Space ${spaceId} not found`);
    if (write && role === "viewer") throw new ForbiddenException("You can only read this space");
    return space;
  }

  async get(spaceId: string, userId: string): Promise<SpaceDto & { noteCount: number; threadCount: number }> {
    const space = await this.assertAccess(spaceId, userId);
    const role = (await this.roleIn(spaceId, userId)) ?? "viewer";
    const [counts] = (await this.sequelize.query(
      `SELECT (SELECT count(*) FROM notes WHERE space_id = :id)::int AS note_count,
              (SELECT count(*) FROM threads WHERE space_id = :id)::int AS thread_count`,
      { type: QueryTypes.SELECT, replacements: { id: spaceId } },
    )) as { note_count: number; thread_count: number }[];
    return { ...this.toDto(space, role), noteCount: counts.note_count, threadCount: counts.thread_count };
  }

  /** Owner only (403 for members, 404 when inaccessible). `text` is already normalised. */
  async setWritingPreferences(spaceId: string, userId: string, text: string | null): Promise<SpaceDto> {
    const space = await this.assertAccess(spaceId, userId);
    if (space.ownerId !== userId) throw new ForbiddenException("Only the owner can change space settings");
    space.writingPreferences = text;
    await space.save();
    return this.toDto(space, "owner");
  }

  /**
   * Writing preferences of the spaces the user owns, for the MCP instructions. Only owned
   * spaces: a space someone else owns carries their text, which must not steer this user's model.
   * Most recently active first (latest note change, or the space's own last change), so the
   * instructions' cap on listed spaces keeps the ones the user is working in.
   */
  async ownedWritingPreferences(userId: string): Promise<{ name: string; text: string }[]> {
    const rows = (await this.sequelize.query(
      `SELECT s.name, s.writing_preferences AS text
       FROM spaces s
       WHERE s.owner_id = :userId AND s.writing_preferences IS NOT NULL
       ORDER BY GREATEST(s.updated_at, COALESCE((SELECT MAX(n.updated_at) FROM notes n WHERE n.space_id = s.id), s.updated_at)) DESC,
                s.created_at DESC`,
      { type: QueryTypes.SELECT, replacements: { userId } },
    )) as { name: string; text: string }[];
    return rows.filter((r) => r.text);
  }

  /** The user's default space: the oldest one they own (created at sign-up as "Notes"). */
  async defaultSpace(userId: string): Promise<Space> {
    const space = await this.spaces.findOne({ where: { ownerId: userId }, order: [["createdAt", "ASC"]] });
    if (!space) throw new NotFoundException("You have no space yet");
    return space;
  }

  /** Resolve a space by id, slug, or name (case-insensitive) among accessible spaces; default when empty. */
  async resolve(userId: string, ref?: string | null): Promise<Space> {
    if (!ref || !ref.trim()) return this.defaultSpace(userId);
    const needle = ref.trim();
    const ids = await this.accessibleSpaceIds(userId);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(needle);
    const space = await this.spaces.findOne({
      where: {
        id: { [Op.in]: ids },
        [Op.or]: isUuid
          ? [{ id: needle }]
          : [
              { slug: needle.toLowerCase() },
              Sequelize.where(Sequelize.fn("lower", Sequelize.col("name")), needle.toLowerCase()),
            ],
      },
    });
    if (!space) throw new NotFoundException(`Space "${needle}" not found`);
    return space;
  }

  toDto(space: Space, role: SpaceRole): SpaceDto {
    return {
      id: space.id,
      name: space.name,
      slug: space.slug,
      description: space.description ?? null,
      ownerId: space.ownerId,
      role,
      writingPreferences: role === "owner" ? (space.writingPreferences ?? null) : null,
      createdAt: space.createdAt.toISOString(),
    };
  }
}
