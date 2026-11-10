import { Module } from "@nestjs/common";
import { ConfigModule } from "../config/config.module";
import { PublicConfigController } from "./public-config.controller";

/** GET /api/config: the browser's runtime settings (web error tracking). */
@Module({ imports: [ConfigModule], controllers: [PublicConfigController] })
export class SentryModule {}
