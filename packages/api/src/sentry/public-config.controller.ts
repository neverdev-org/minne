import { Controller, Get, Header } from "@nestjs/common";
import { Public } from "../common/decorators/public.decorator";
import type { ConfigService } from "../config/config.service";
import { publicConfig, type PublicConfig } from "./web-config";

/** Runtime settings the web app reads on load. Public: it carries nothing secret. */
@Controller("config")
export class PublicConfigController {
  constructor(private readonly config: ConfigService) {}

  @Public()
  @Get()
  @Header("Cache-Control", "no-store")
  get(): PublicConfig {
    return publicConfig({
      sentryWebDsn: this.config.sentryWebDsn,
      sentryEnvironment: this.config.sentryEnvironment,
      sentryRelease: this.config.sentryRelease,
    });
  }
}
