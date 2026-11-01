import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { ConfigModule } from "../config/config.module";
import { ConfigService } from "../config/config.service";

@Module({
  imports: [
    ConfigModule,
    SequelizeModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        dialect: "postgres",
        uri: config.databaseUrl,
        autoLoadModels: true,
        synchronize: false, // schema comes from migrations only
        logging: false,
        pool: { max: 10, min: 1, acquire: 30000, idle: 10000 },
      }),
    }),
  ],
  exports: [SequelizeModule],
})
export class DatabaseModule {}
