# Build, publish, deploy

One image: a GitHub release builds and pushes it, and a
compose layer outside the repo deploys it with `just deploy`.

## Image

`Dockerfile` builds core, API and frontend from the workspace root (Node 24) and ships a runtime
image with only the API's production dependencies plus `frontend/dist`. The API serves the SPA in
production, so a single container answers `/`, `/api/*`, `/api/mcp` and the OAuth endpoints at the
origin root. `APP_VERSION` is baked in as a build arg and reported by `GET /api/health`.

Local build and boot:

```bash
./docker.sh build            # minne:<package.json version>
docker compose up -d --build api migrate   # dev override: http://localhost:4302
```

## Publish

Publishing a GitHub release (`release: published`) runs `.github/workflows/release.yml`, which
builds the image from the release tag and pushes it as `<REGISTRY_HOST>/minne:<tag>` and
`:stable` (`stable` only moves on non-prerelease releases). Configure the repository:

- environment `publish`
- variable `REGISTRY_HOST`
- variable `IMAGE_PLATFORMS` (optional, default `linux/amd64`; e.g. `linux/arm64` or
  `linux/amd64,linux/arm64` for a multi-arch manifest, built through QEMU)
- secrets `REGISTRY_USERNAME`, `REGISTRY_PASSWORD`

`workflow_dispatch` with a `tag` input builds and pushes that tag without touching `stable`.
Pull requests run `.github/workflows/pr-verify.yml` (build, tests, image build).

Manual publish from a laptop: `REGISTRY_HOST=registry.example.com ./docker.sh build push`
(`ARCH=arm64` or a trailing `arm64` argument to cross-build).

## Deploy

`compose.yml` is the environment-neutral stack (api, migrate, db). The prod layer lives in a
directory outside the repo, for example `../minne-prod`:

```
minne-prod/
  compose.prod.yml   # from deploy/compose.prod.example.yml (Caddy labels, network, backups)
  .env               # from deploy/.env.prod.example
  secrets/           # optional *_FILE secrets
```

Then, with a Docker context named `prod` pointing at the VPS:

```bash
just deploy v1.0.0 ../minne-prod prod
```

That pulls the tagged image, runs migrations (the `migrate` service gates `api`), and recreates
the API. Rollback is the same command with an older tag. Preview the merged config with
`docker --context prod compose --project-directory ../minne-prod -f compose.yml -f ../minne-prod/compose.prod.yml config`.

Notes:

- `API_BASE_URL` and `FRONTEND_BASE_URL` must both be the public https origin; the OAuth issuer and
  the MCP resource URL are derived from it, and production refuses an http issuer.
- `AUTH_PROVIDERS=github,oidc` for a public instance. `dev` signs everyone in as admin; production
  refuses to start with it (or with nothing set) unless `ALLOW_INSECURE_DEV_LOGIN=true`.
  Set `ALLOWED_USERS` before the first sign-in (the first account becomes admin). GitHub: an
  OAuth app whose callback is `<origin>/api/auth/github/callback`. Matrix: a confidential client
  in Matrix Authentication Service (`clients:` in its config) with redirect URI
  `<origin>/api/auth/oidc/callback`, `OIDC_ISSUER_URL` = the MAS public base URL.
- Embeddings: point `OPENAI_BASE_URL`/`EMBED_MODEL` at a local model; the vector column adapts to the
  model's size on first use.

## Deploy to Docker Swarm

`deploy/stack.swarm.example.yml` is a complete stack: the API (which runs migrations before it
starts, single replica, stop-first updates), Postgres pinned to the node labelled
`minne.db=true`, caddy-docker-proxy labels, the backup hook, and every credential as a Docker
secret (`*_FILE` variables, which the API and the migration runner both read). Set it up once:

```bash
mkdir ../minne-prod && cp deploy/stack.swarm.example.yml ../minne-prod/stack.yml \
  && cp deploy/stack.env.example ../minne-prod/stack.env   # edit
docker node update --label-add minne.db=true <node>
printf '%s' 'postgresql://minne:<pw>@db:5432/minne' | docker secret create minne_database_url -
# … the other secrets listed in the stack file header
```

Then `just deploy-swarm v1.0.0 ../minne-prod`, which sources `stack.env` (Swarm does not read
env files itself) and runs `docker stack deploy --with-registry-auth`. Rollback is the same
command with an older tag. The GitHub OAuth app's callback is
`https://<PUBLIC_HOST>/api/auth/github/callback`; the MAS client's redirect URI is
`https://<PUBLIC_HOST>/api/auth/oidc/callback`.
