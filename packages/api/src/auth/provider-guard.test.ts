import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkAuthProviders } from "./provider-guard";

describe("checkAuthProviders", () => {
  it("allows dev in development without a word", () => {
    assert.deepEqual(checkAuthProviders({ providers: ["dev"], isProduction: false, allowInsecureDevLogin: false }), {
      warnings: [],
    });
  });

  it("refuses dev in production unless opted in", () => {
    const r = checkAuthProviders({ providers: ["dev", "github"], isProduction: true, allowInsecureDevLogin: false });
    assert.match(r.error ?? "", /ALLOW_INSECURE_DEV_LOGIN/);
    const opted = checkAuthProviders({ providers: ["dev"], isProduction: true, allowInsecureDevLogin: true });
    assert.equal(opted.error, undefined);
    assert.equal(opted.warnings.length, 1);
  });

  it("explains an unset AUTH_PROVIDERS in production", () => {
    const r = checkAuthProviders({ providers: [], isProduction: true, allowInsecureDevLogin: false });
    assert.match(r.error ?? "", /AUTH_PROVIDERS is not set/);
    const dev = checkAuthProviders({ providers: [], isProduction: false, allowInsecureDevLogin: false });
    assert.match(dev.error ?? "", /no known provider/);
  });

  it("is quiet for real providers in production", () => {
    assert.deepEqual(
      checkAuthProviders({ providers: ["github", "oidc"], isProduction: true, allowInsecureDevLogin: false }),
      { warnings: [] },
    );
  });
});
