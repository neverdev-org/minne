import { Controller, Get } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import type { Sequelize } from "sequelize";
import { Public } from "../common/decorators/public.decorator";

@Controller("health")
export class HealthController {
  constructor(@InjectConnection() private readonly sequelize: Sequelize) {}

  @Public()
  @Get()
  async health() {
    let database = "ok";
    try {
      await this.sequelize.query("SELECT 1");
    } catch {
      database = "down";
    }
    return {
      status: database === "ok" ? "ok" : "degraded",
      database,
      version: process.env.APP_VERSION ?? "dev",
      time: new Date().toISOString(),
    };
  }
}
