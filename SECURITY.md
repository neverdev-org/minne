# Security

Minne is a self-hosted notes server that AI clients write to over MCP. It is meant to run
behind a reverse proxy with HTTPS, for one person or a small group who trust each other.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private vulnerability
reporting on this repository ("Report a vulnerability" under the Security tab). You will get an
acknowledgement within a few days. There is no bug bounty.

## Supported versions

Only the latest release is supported. Minne is pre-1.0: upgrades can change the database
schema and migrations are forward-only, so back up the database before upgrading.

## What a deployment must get right

- **Never enable the `dev` provider on a reachable server.** It signs every visitor in as an
  admin. With `NODE_ENV=production` the API refuses to start with `dev`, or with
  `AUTH_PROVIDERS` unset, unless `ALLOW_INSECURE_DEV_LOGIN=true` is set on purpose.
- **Set `ALLOWED_USERS` to yourself before the instance is reachable.** The first account that
  signs in becomes an instance admin. With `ALLOWED_USERS=*` that is whoever gets there first.
- **Run behind HTTPS.** Session cookies are `Secure` in production, and OAuth for MCP clients
  requires an `https://` issuer.
- **`TRUST_PROXY`.** It defaults to `1` in production, which trusts one hop of `X-Forwarded-*`
  headers. If the container is exposed directly, without a proxy, set `TRUST_PROXY=0`, otherwise
  clients can spoof their address to the rate limiter.
- **Secrets.** Every secret setting accepts a `*_FILE` variant for Docker secrets. `JWT_SECRET`
  must be long and random; rotating it signs everyone out.

## Scope and known limits

- OAuth 2.1 dynamic client registration is open to anyone, as the MCP specification requires. A
  registered client only obtains a token after a signed-in user approves it on the consent page,
  and tokens are scoped to that user. OAuth tokens live 30 days and are not refreshed.
- The OAuth endpoints (`/register`, `/token`, `/authorize`, `/revoke`) are rate limited. The web
  sign-in start and callback, `/api/mcp`, search and share links are not. Share-link tokens are
  256-bit random, so guessing one is not practical.
- Note content written by one client is shown to other clients as data, wrapped and labelled as
  such, but a model that reads it can still be influenced by it. Treat notes as untrusted input
  to the model, the same as any document it reads.
- Raw HTML in notes is never rendered. External images are shown as links, not loaded.
- There is no per-space sharing UI yet; members are modelled but only the owner uses a space.
