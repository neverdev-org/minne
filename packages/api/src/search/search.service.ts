import { cosineDistanceSql } from "../embeddings/vector-index";
import { Injectable, Logger } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { QueryTypes, type Sequelize } from "sequelize";
import type { AuthUser } from "../auth/auth-user";
import type { SpacesService } from "../spaces/spaces.service";
import type { EmbeddingService } from "../embeddings/embedding.service";
import { toVectorLiteral } from "../embeddings/chunk-embeddings.repository";
import { capPerGroup, normalizeScores, rrfMerge } from "./rrf";

export interface SearchHit {
  noteId: string;
  title: string;
  blockId: string | null;
  snippet: string;
  /** Relative to the best hit (1); kept for the web. Models get `rank` and `matchedBy`. */
  score: number;
  /** 1-based position in the fused ranking. */
  rank: number;
  /** Which legs found this chunk: a hit from both is far stronger than from one. */
  matchedBy: ("fulltext" | "semantic")[];
  /** Provenance of the note's last write (OAuth client id, `pat:<id>` or `web`). */
  writtenBy: string;
}

interface Row {
  chunk_id: string;
  note_id: string;
  title: string;
  block_id: string | null;
  snippet: string;
  written_by: string;
}

const MAX_LIMIT = 50;
/** Each leg fetches more than `limit` so fusion has something to merge. */
const CANDIDATE_FACTOR = 3;

/**
 * Hybrid search: Postgres FTS (websearch_to_tsquery, ts_rank_cd) and pgvector
 * cosine top-k over chunk embeddings, fused with reciprocal rank fusion (k=60)
 * and grouped so one note contributes at most two hits. The vector leg is
 * skipped when embeddings are disabled or the query embedding fails.
 */
@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly spacesService: SpacesService,
    private readonly embeddings: EmbeddingService,
  ) {}

  async search(user: AuthUser, opts: { q: string; spaceId?: string | null; limit?: number }): Promise<SearchHit[]> {
    const q = opts.q?.trim();
    if (!q) return [];
    const limit = Math.min(Math.max(opts.limit ?? 10, 1), MAX_LIMIT);
    const candidates = limit * CANDIDATE_FACTOR;

    if (opts.spaceId) await this.spacesService.assertAccess(opts.spaceId, user.id);
    const spaceIds = opts.spaceId ? [opts.spaceId] : await this.spacesService.accessibleSpaceIds(user.id);
    if (spaceIds.length === 0) return [];

    const [fts, vec] = await Promise.all([
      this.fulltext(q, spaceIds, candidates),
      this.vector(q, spaceIds, candidates),
    ]);

    const byChunk = new Map<string, Row>();
    for (const row of [...fts, ...vec]) if (!byChunk.has(row.chunk_id)) byChunk.set(row.chunk_id, row);
    // Prefer the FTS snippet (highlighted) when a chunk appears in both legs.
    for (const row of fts) byChunk.set(row.chunk_id, row);

    const inFts = new Set(fts.map((r) => r.chunk_id));
    const inVec = new Set(vec.map((r) => r.chunk_id));
    const merged = rrfMerge([fts.map((r) => r.chunk_id), vec.map((r) => r.chunk_id)]);
    const hits: SearchHit[] = merged.map(({ key, score }) => {
      const row = byChunk.get(key)!;
      const matchedBy: SearchHit["matchedBy"] = [];
      if (inFts.has(key)) matchedBy.push("fulltext");
      if (inVec.has(key)) matchedBy.push("semantic");
      return {
        noteId: row.note_id,
        title: row.title,
        blockId: row.block_id,
        snippet: row.snippet,
        score,
        rank: 0,
        matchedBy,
        writtenBy: row.written_by,
      };
    });
    return normalizeScores(capPerGroup(hits, (h) => h.noteId, 2).slice(0, limit)).map((h, i) => ({
      ...h,
      rank: i + 1,
    }));
  }

  /**
   * Full text matches *any* of the query's terms, not all of them: models search in
   * sentences ("how are conversations grouped into threads"), and an AND of every word
   * only ever hit one- or two-word queries. `any` is `plainto_tsquery` (stemmed, stop
   * words dropped) with its ANDs turned into ORs via the text form, which never
   * re-tokenises lexemes. Ranking still puts blocks that satisfy the strict websearch
   * query (every term, phrases, -negation) first, then `ts_rank_cd`, which rewards
   * matching more of the terms. Nothing matches when the query is only stop words.
   */
  private async fulltext(q: string, spaceIds: string[], limit: number): Promise<Row[]> {
    return (await this.sequelize.query(
      `WITH query AS (
         SELECT websearch_to_tsquery('english', :q) AS strict,
                nullif(replace(plainto_tsquery('english', :q)::text, ' & ', ' | '), '')::tsquery AS any
       )
       SELECT c.id AS chunk_id, c.note_id, n.title, c.block_id, n.updated_by_client AS written_by,
              ts_headline('english', c.text, query.any,
                'MaxWords=40, MinWords=12, MaxFragments=2, FragmentDelimiter=" … ", StartSel=**, StopSel=**') AS snippet
       FROM chunks c
       JOIN notes n ON n.id = c.note_id
       CROSS JOIN query
       WHERE n.space_id IN (:spaceIds) AND query.any IS NOT NULL AND c.tsv @@ query.any
       ORDER BY (c.tsv @@ query.strict) DESC, ts_rank_cd(c.tsv, query.any) DESC, n.updated_at DESC
       LIMIT :limit`,
      { type: QueryTypes.SELECT, replacements: { q, spaceIds, limit } },
    )) as Row[];
  }

  private async vector(q: string, spaceIds: string[], limit: number): Promise<Row[]> {
    const embedding = await this.embeddings.embedQuery(q);
    if (!embedding) return [];
    try {
      return (await this.sequelize.query(
        `SELECT c.id AS chunk_id, c.note_id, n.title, c.block_id, n.updated_by_client AS written_by, left(c.text, 300) AS snippet
         FROM chunk_embeddings e
         JOIN chunks c ON c.id = e.chunk_id
         JOIN notes n ON n.id = c.note_id
         WHERE e.model = :model AND n.space_id IN (:spaceIds)
         ORDER BY ${cosineDistanceSql("e.embedding", ":vec", this.embeddings.dimensions)}
         LIMIT :limit`,
        {
          type: QueryTypes.SELECT,
          replacements: { model: this.embeddings.model, spaceIds, vec: toVectorLiteral(embedding), limit },
        },
      )) as Row[];
    } catch (err) {
      this.logger.warn(`Vector search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }
}
