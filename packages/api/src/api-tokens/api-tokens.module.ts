import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { ApiToken } from "./api-token.model";
import { ApiTokensController } from "./api-tokens.controller";
import { ApiTokensService } from "./api-tokens.service";

@Module({
  imports: [SequelizeModule.forFeature([ApiToken])],
  controllers: [ApiTokensController],
  providers: [ApiTokensService],
  exports: [ApiTokensService, SequelizeModule],
})
export class ApiTokensModule {}
