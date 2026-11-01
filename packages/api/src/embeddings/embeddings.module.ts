import { Module } from "@nestjs/common";
import { ConfigModule } from "../config/config.module";
import { ChunkEmbeddingsRepository } from "./chunk-embeddings.repository";
import { EmbeddingQueue } from "./embedding-queue";
import { EmbeddingService } from "./embedding.service";

@Module({
  imports: [ConfigModule],
  providers: [EmbeddingService, ChunkEmbeddingsRepository, EmbeddingQueue],
  exports: [EmbeddingService, ChunkEmbeddingsRepository, EmbeddingQueue],
})
export class EmbeddingsModule {}
