import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ConfigModule } from "./config/config.module";
import { DatabaseModule } from "./database/database.module";
import { HealthModule } from "./health/health.module";
import { AuthModule } from "./auth/auth.module";
import { JwtAuthGuard } from "./auth/jwt-auth.guard";
import { ApiTokensModule } from "./api-tokens/api-tokens.module";
import { OauthModule } from "./oauth/oauth.module";
import { OAuthConsentModule } from "./oauth-consent/oauth-consent.module";
import { SpacesModule } from "./spaces/spaces.module";
import { NotesModule } from "./notes/notes.module";
import { ThreadsModule } from "./threads/threads.module";
import { SearchModule } from "./search/search.module";
import { EmbeddingsModule } from "./embeddings/embeddings.module";
import { SharesModule } from "./shares/shares.module";
import { RecentModule } from "./recent/recent.module";
import { ActivityModule } from "./activity/activity.module";
import { McpModule } from "./mcp/mcp.module";
import { InvitesModule } from "./invites/invites.module";
import { DebugErrorModule } from "./sentry/debug-error.module";
import { SentryModule } from "./sentry/sentry.module";

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    HealthModule,
    AuthModule,
    ApiTokensModule,
    OauthModule,
    OAuthConsentModule,
    SpacesModule,
    NotesModule,
    ThreadsModule,
    SearchModule,
    EmbeddingsModule,
    SharesModule,
    RecentModule,
    ActivityModule,
    McpModule,
    InvitesModule,
    SentryModule,
    DebugErrorModule.register(),
  ],
  providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],
})
export class AppModule {}
