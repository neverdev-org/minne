import { Injectable, Logger } from "@nestjs/common";
import OpenAI from "openai";
import type { ConfigService } from "../config/config.service";

/** Inputs per /v1/embeddings call. */
const BATCH_SIZE = 64;
/** Rough token guard (≈ 2k tokens); the embedding models cap at 8k tokens. */
const MAX_CHARS = 8000;

/**
 * Thin client over any OpenAI-compatible embeddings endpoint. Disabled (and
 * every call returns null) when no API key is configured, so search and the
 * queue degrade to FTS only instead of failing.
 */
@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly client: OpenAI | null;
  readonly model: string;
  /** Vector size as configured (EMBED_DIMENSIONS). */
  readonly configuredDimensions: number;
  /** Effective vector size: configured, or what the model actually returned. */
  dimensions: number;

  constructor(private readonly config: ConfigService) {
    this.model = config.embedModel;
    this.configuredDimensions = config.embedDimensions;
    this.dimensions = config.embedDimensions;
    if (config.openaiApiKey) {
      this.client = new OpenAI({ apiKey: config.openaiApiKey, baseURL: config.openaiBaseUrl });
    } else {
      this.client = null;
      this.logger.warn("OPENAI_API_KEY not set: vector search and embeddings are disabled");
    }
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  /** Embed many texts (batched). Throws on API failure; callers decide how to degrade. */
  async embed(texts: string[]): Promise<number[][]> {
    if (!this.client) throw new Error("Embeddings are disabled (no OPENAI_API_KEY)");
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      const batch = texts.slice(i, i + BATCH_SIZE).map((t) => truncate(t));
      const response = await this.client.embeddings.create({
        model: this.model,
        input: batch,
        // `dimensions` is only honoured by the text-embedding-3 family; other
        // providers reject unknown parameters, so send it only where it applies.
        ...(this.model.startsWith("text-embedding-3") ? { dimensions: this.dimensions } : {}),
      });
      const sorted = [...response.data].sort((a, b) => a.index - b.index);
      for (const item of sorted) out.push(item.embedding);
    }
    return out;
  }

  /** Embed a single query; null when disabled or on failure (search degrades gracefully). */
  async embedQuery(text: string): Promise<number[] | null> {
    if (!this.client) return null;
    try {
      const [vector] = await this.embed([text]);
      return vector ?? null;
    } catch (err) {
      this.logger.warn(`Query embedding failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
}

function truncate(text: string): string {
  const t = text.trim() || " ";
  return t.length > MAX_CHARS ? t.slice(0, MAX_CHARS) : t;
}
