import { test } from "node:test";
import assert from "node:assert/strict";
import { identityFromClaims } from "./oidc.provider";

const ISSUER = "https://auth.example.org";

test("OIDC identity keeps a verified email and one without a verification claim", () => {
  assert.equal(
    identityFromClaims({ email: "anna@example.org", email_verified: true }, ISSUER, "s1").email,
    "anna@example.org",
  );
  assert.equal(identityFromClaims({ email: "anna@example.org" }, ISSUER, "s1").email, "anna@example.org");
});

test("OIDC identity drops an email the issuer marks unverified", () => {
  assert.equal(identityFromClaims({ email: "anna@example.org", email_verified: false }, ISSUER, "s1").email, null);
  assert.equal(identityFromClaims({ email: "anna@example.org", email_verified: "false" }, ISSUER, "s1").email, null);
});

test("OIDC identity maps profile claims", () => {
  const id = identityFromClaims({ preferred_username: "anna", picture: "https://x/a.png" }, ISSUER, "s1");
  assert.deepEqual(id, {
    provider: "oidc",
    issuer: ISSUER,
    providerId: "s1",
    login: "anna",
    displayName: "anna",
    avatarUrl: "https://x/a.png",
    email: null,
  });
});
