import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { publicConfig } from "./web-config";

describe("publicConfig", () => {
  it("is off without a web DSN, whatever the server DSN is", () => {
    assert.deepEqual(publicConfig({ sentryEnvironment: "production", sentryRelease: "v1" }), { sentry: null });
    assert.deepEqual(publicConfig({ sentryWebDsn: "  ", sentryEnvironment: "production" }), { sentry: null });
  });

  it("hands the browser the DSN, environment and release", () => {
    assert.deepEqual(
      publicConfig({ sentryWebDsn: "https://k@o.example/2", sentryEnvironment: "production", sentryRelease: "v1.2.3" }),
      {
        sentry: { dsn: "https://k@o.example/2", environment: "production", release: "v1.2.3" },
      },
    );
    assert.equal(
      publicConfig({ sentryWebDsn: "https://k@o.example/2", sentryEnvironment: "development" }).sentry?.release,
      null,
    );
  });
});
