import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { GithubProvider } from "./providers/github.provider";
import { ProviderError } from "./providers/external-identity";

const config = { github: { clientId: "cid", clientSecret: "sec" } } as never;
const realFetch = globalThis.fetch;

function fakeFetch(
  routes: Record<string, { status?: number; body: unknown }>,
  calls: Array<{ url: string; init?: RequestInit }> = [],
) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes[url];
    if (!route) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

describe("GithubProvider", () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("builds the authorize URL with our state and callback", async () => {
    const { url } = await new GithubProvider(config).start("st4te", "https://m.example/api/auth/github/callback");
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, "https://github.com/login/oauth/authorize");
    assert.equal(u.searchParams.get("client_id"), "cid");
    assert.equal(u.searchParams.get("state"), "st4te");
    assert.equal(u.searchParams.get("redirect_uri"), "https://m.example/api/auth/github/callback");
    assert.equal(u.searchParams.get("scope"), "read:user user:email");
  });

  it("exchanges the code and normalises the profile, fetching a private email", async () => {
    const calls = fakeFetch({
      "https://github.com/login/oauth/access_token": { body: { access_token: "gho_x", token_type: "bearer" } },
      "https://api.github.com/user": {
        body: { id: 583231, login: "octocat", name: "The Octocat", avatar_url: "https://a/x.png", email: null },
      },
      "https://api.github.com/user/emails": {
        body: [
          { email: "old@example.org", primary: false, verified: true },
          { email: "jon@example.org", primary: true, verified: true },
        ],
      },
    });
    const identity = await new GithubProvider(config).callback(
      new URL("https://m.example/api/auth/github/callback?code=c0de&state=s"),
      "https://m.example/api/auth/github/callback",
      { state: "s" },
    );
    assert.deepEqual(identity, {
      provider: "github",
      issuer: "github.com",
      providerId: "583231",
      login: "octocat",
      displayName: "The Octocat",
      avatarUrl: "https://a/x.png",
      email: "jon@example.org",
    });
    const tokenCall = calls.find((c) => c.url.includes("access_token"))!;
    assert.deepEqual(JSON.parse(String(tokenCall.init?.body)), {
      client_id: "cid",
      client_secret: "sec",
      code: "c0de",
      redirect_uri: "https://m.example/api/auth/github/callback",
    });
    const userCall = calls.find((c) => c.url.endsWith("/user"))!;
    assert.equal((userCall.init?.headers as Record<string, string> | undefined)?.Authorization, "Bearer gho_x");
  });

  it("turns provider-side failures into ProviderError", async () => {
    const provider = new GithubProvider(config);
    const redirect = "https://m.example/api/auth/github/callback";
    await assert.rejects(
      provider.callback(new URL(`${redirect}?error=access_denied`), redirect, { state: "s" }),
      ProviderError,
    );
    await assert.rejects(provider.callback(new URL(`${redirect}?state=s`), redirect, { state: "s" }), ProviderError);
    fakeFetch({ "https://github.com/login/oauth/access_token": { body: { error: "bad_verification_code" } } });
    await assert.rejects(
      provider.callback(new URL(`${redirect}?code=x&state=s`), redirect, { state: "s" }),
      ProviderError,
    );
  });
});
