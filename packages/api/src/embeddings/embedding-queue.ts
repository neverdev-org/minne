import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import type { ChunkEmbeddingsRepository } from "./chunk-embeddings.repository";
import type { EmbeddingService } from "./embedding.service";

const MAX_ATTEMPTS = 5;
const BACKOFF_MS = [1_000, 4_000, 16_000, 60_000, 180_000];

/**
 * In-process background embedder. Writes call `enqueue(noteId)` and return
 * immediately; a single worker loop embeds the note's chunks that lack a vector
 * for the configured model. Failures are retried with backoff and logged, and
 * never propagate into request handlers. On boot, notes with missing embeddings
 * are backfilled (covers a model change or a crash mid-queue).
 */
@Injectable()
export class EmbeddingQueue implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(EmbeddingQueue.name);
  private readonly pending = new Set<string>();
  private readonly attempts = new Map<string, number>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private running = false;
  private stopped = false;

  constructor(
    private readonly embeddings: EmbeddingService,
    private readonly repo: ChunkEmbeddingsRepository,
  ) {}

  enqueue(noteId: string): void {
    if (!this.embeddings.enabled || this.stopped) return;
    this.pending.add(noteId);
    void this.run();
  }

  get size(): number {
    return this.pending.size;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.embeddings.enabled) return;
    try {
      // EMBED_DIMENSIONS is a hint; the real size is learned from the first vector the
      // model returns (see process()). Both paths retype the column when it differs.
      if (await this.repo.ensureDimensions(this.embeddings.dimensions)) {
        this.logger.warn(
          `chunk_embeddings.embedding retyped to vector(${this.embeddings.dimensions}) for ${this.embeddings.model}`,
        );
      }
      const notes = await this.repo.notesMissing(this.embeddings.model);
      if (notes.length) {
        this.logger.log(`Backfilling embeddings for ${notes.length} note(s) (${this.embeddings.model})`);
        for (const id of notes) this.pending.add(id);
        void this.run();
      }
    } catch (err) {
      this.logger.error(`Embedding backfill scan failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.pending.size > 0 && !this.stopped) {
        const noteId = this.pending.values().next().value as string;
        this.pending.delete(noteId);
        try {
          await this.process(noteId);
          this.attempts.delete(noteId);
        } catch (err) {
          this.retry(noteId, err);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async process(noteId: string): Promise<void> {
    const missing = await this.repo.missingForNote(noteId, this.embeddings.model);
    if (missing.length === 0) return;
    const vectors = await this.embeddings.embed(missing.map((m) => m.text));
    const actual = vectors[0]?.length ?? 0;
    if (actual > 0 && actual !== this.embeddings.dimensions) {
      // Local models rarely match the configured size on the first try; adapt the
      // column to what the model actually returns instead of failing every insert.
      this.embeddings.dimensions = actual;
      if (await this.repo.ensureDimensions(actual)) {
        this.logger.warn(
          `${this.embeddings.model} returns ${actual}-dim vectors (EMBED_DIMENSIONS=${this.embeddings.configuredDimensions}); ` +
            `column retyped to vector(${actual}). Set EMBED_DIMENSIONS=${actual} to silence this.`,
        );
      }
    }
    await this.repo.upsertMany(
      this.embeddings.model,
      missing.map((m, i) => ({ chunkId: m.id, embedding: vectors[i] ?? [] })),
    );
    this.logger.debug(`Embedded ${missing.length} chunk(s) for note ${noteId}`);
  }

  private retry(noteId: string, err: unknown): void {
    const n = (this.attempts.get(noteId) ?? 0) + 1;
    this.attempts.set(noteId, n);
    const message = err instanceof Error ? err.message : String(err);
    if (n >= MAX_ATTEMPTS || this.stopped) {
      this.logger.error(`Giving up embedding note ${noteId} after ${n} attempts: ${message}`);
      this.attempts.delete(noteId);
      return;
    }
    const delay = BACKOFF_MS[Math.min(n - 1, BACKOFF_MS.length - 1)];
    this.logger.warn(`Embedding note ${noteId} failed (attempt ${n}): ${message}; retrying in ${delay} ms`);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.pending.add(noteId);
      void this.run();
    }, delay);
    timer.unref();
    this.timers.add(timer);
  }
}
