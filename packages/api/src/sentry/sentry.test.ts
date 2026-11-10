import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scrubEvent, type Sentry } from "./sentry";

describe("scrubEvent", () => {
  it("drops bodies, cookies, query strings, auth headers and the client address", () => {
    const event = {
      user: { id: "u1", ip_address: "203.0.113.9" },
      request: {
        method: "POST",
        url: "https://notes.example/api/notes/n1",
        data: "# secret note body",
        cookies: { access_token: "jwt" },
        query_string: "q=secret",
        headers: { authorization: "Bearer mn_x", cookie: "a=b", "user-agent": "curl" },
      },
      extra: { long: "x".repeat(900), nested: { deep: "y".repeat(900) } },
      breadcrumbs: [{ message: "z".repeat(900) }],
    } as unknown as Sentry.ErrorEvent;
    const out = scrubEvent(event);
    assert.deepEqual(out.user, { id: "u1" });
    const req = out.request as Record<string, unknown>;
    assert.equal(req.data, undefined);
    assert.equal(req.cookies, undefined);
    assert.equal(req.query_string, undefined);
    assert.deepEqual(req.headers, { "user-agent": "curl" });
    assert.equal((out.extra!.long as string).length, 501);
    assert.equal(((out.extra!.nested as { deep: string }).deep).length, 501);
    assert.equal((out.breadcrumbs![0].message as string).length, 501);
  });

  it("leaves an event without request or user alone", () => {
    const out = scrubEvent({ message: "plain" } as Sentry.ErrorEvent);
    assert.deepEqual(out, { message: "plain" });
  });
});
