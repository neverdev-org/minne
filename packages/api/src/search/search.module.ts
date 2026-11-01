import { Module } from "@nestjs/common";
import { SpacesModule } from "../spaces/spaces.module";
import { EmbeddingsModule } from "../embeddings/embeddings.module";
import { SearchController } from "./search.controller";
import { SearchService } from "./search.service";

@Module({
  imports: [SpacesModule, EmbeddingsModule],
  controllers: [SearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
