import { Controller, type DynamicModule, Get, NotFoundException, Query } from "@nestjs/common";
import { Module } from "@nestjs/common";
import { Public } from "../common/decorators/public.decorator";
import { sentryEnabled } from "../sentry/sentry";

/**
 * Dev/staging only: hit these to confirm error tracking works end to end.
 * `register()` adds the controller only when NODE_ENV is not production, so the
 * routes do not exist in a production image. With no DSN set, Sentry is off and
 * the request simply returns a normal 500.
 *
 *   curl 'http://localhost:4301/api/_debug/error'          (500 — reported when Sentry is on)
 *   curl 'http://localhost:4301/api/_debug/error?type=http' (404 — must NOT be reported)
 */
@Controller("_debug")
class DebugErrorController {
  @Public()
  @Get("error")
  trigger(@Query("type") type?: string) {
    if (type === "http") throw new NotFoundException("debug: expected client error (should not be reported)");
    throw new Error(`minne: Sentry test error ${new Date().toISOString()} (sentry=${sentryEnabled()})`);
  }
}

@Module({})
export class DebugErrorModule {
  static register(): DynamicModule {
    return {
      module: DebugErrorModule,
      controllers: process.env.NODE_ENV === "production" ? [] : [DebugErrorController],
    };
  }
}
