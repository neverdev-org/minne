import { Module } from "@nestjs/common";
import { ConfigModule as NestConfigModule } from "@nestjs/config";
import { configValidationSchema } from "./config.schema";
import { ConfigService } from "./config.service";
import { resolveFileSecrets } from "./file-secrets";

/**
 * Configuration = process.env with `*_FILE` secrets resolved (see file-secrets.ts).
 * Validation runs here on that merged copy rather than through Nest's
 * `validationSchema`, which only ever looks at `process.env` and would therefore
 * reject a required key that is supplied as a file. Validated values (defaults and
 * numeric coercion applied by Joi) reach `ConfigService` through `load`, and
 * `process.env` is left untouched.
 */
function validatedConfig(): Record<string, unknown> {
  const { error, value } = configValidationSchema.validate(resolveFileSecrets(), {
    allowUnknown: true,
    abortEarly: false,
    convert: true,
  });
  if (error) throw new Error(`Config validation error: ${error.message}`);
  return value as Record<string, unknown>;
}

const config = validatedConfig();

@Module({
  imports: [
    NestConfigModule.forRoot({
      isGlobal: true,
      // Nest's `get` consults process.env before loaded config; file-backed keys are
      // absent there, and plain keys carry the same value, so loaded config is
      // authoritative in practice. `ignoreEnvVars` makes that explicit.
      ignoreEnvVars: true,
      load: [() => config],
    }),
  ],
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
