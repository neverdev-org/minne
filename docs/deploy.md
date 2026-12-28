# Build, publish, deploy

One image: the API serves the web app in production, so a single container answers `/`, `/api/*`,
`/api/mcp` and the OAuth endpoints at the origin root. This page covers building it, running it with
compose, and one concrete deployment example (Swarm behind Caddy). The exact `env_file: .env`, secrets
and reverse-proxy wiring live in the example files under `deploy/`.

## Build the image

`Dockerfile` builds core, API and frontend from the workspace root (Node 26) and ships a runtime image
with only the API's production dependencies, `frontend/dist` and the JS migrations the API applies on
start. `APP_VERSION` is baked in as a build arg and reported by `GET /api/health`.

```bash
./docker.sh build            # minne:<package.json version>, built for this machine's arch
```

Boot that image locally with the tracked dev override layer (`compose.override.yml`), which builds the
image and maps host ports — this is the fastest way to test what a release will ship:

```bash
cp .env.example .env         # set the required settings; API/FRONTEND base URLs → http://localhost:4302
docker compose up -d --build api   # http://localhost:4302
```

For the settings a real instance needs (`AUTH_PROVIDERS`, `ALLOWED_USERS`, base URLs, HTTPS), see the
"Run it" section of `README.md` and `SECURITY.md`.

## Publish

Publishing a GitHub release (`release: published`) runs `.github/workflows/release.yml`, which builds
the image from the release tag for `linux/amd64` and `linux/arm64` and pushes it as
`ghcr.io/neverdev-org/minne:<tag>` and `:stable` (`stable` only moves on non-prerelease releases). The
workflow signs in to GHCR with its own `GITHUB_TOKEN`, so that needs no secrets. It runs in the
`publish` environment.

To push the same tags to a second registry as `<REGISTRY_HOST>/minne`, configure the repository:

- variable `REGISTRY_HOST`
- secrets `REGISTRY_USERNAME`, `REGISTRY_PASSWORD`

The first push creates the GHCR package as private. Make it public once, under the package's settings.

`workflow_dispatch` with a `tag` input builds and pushes that tag without touching `stable`. Pull
requests run `.github/workflows/pr-verify.yml` (build, tests, image build).

Manual publish from a laptop: `REGISTRY_HOST=registry.example.com ./docker.sh build push` (`ARCH=arm64`
or a trailing `arm64` argument to cross-build).

## Run with compose

`compose.yml` is the environment-neutral stack (api, db). A real deployment adds a layer in a
directory **outside** the repo, for example `../minne-prod`, so the dev `.env` never reaches
production:

```
minne-prod/
  compose.prod.yml   # copy from deploy/compose.prod.example.yml (reverse-proxy labels, network, backups)
  .env               # your production env (the settings from README; never committed)
  secrets/           # optional *_FILE secrets
```

Bring it up with `docker compose`, pointing `--project-directory` at that directory and layering the
prod file over the base stack:

```bash
docker compose --project-directory ../minne-prod \
  -f compose.yml -f ../minne-prod/compose.prod.yml up -d
```

### Migrations

The image migrates itself: before the API starts listening it applies every pending migration
(Umzug over the JS files in `packages/api/src/database/migrations`, recorded in the shared
`SequelizeMeta` table), so `docker compose up -d api` on a fresh volume is enough. It takes a
Postgres advisory lock for the run, so several replicas booting at once apply each migration exactly
once. Set `MIGRATE_ON_START=false` to keep running migrations as a separate step instead; the API
then exits at boot on a database that is behind, because start-up itself reads the schema.

To undo the last migration inside a running container (where `sequelize-cli` still ships):

```bash
docker compose exec -w /app/packages/api api npx sequelize-cli db:migrate:undo
```

> **The `justfile` recipes are maintainer-only.** `just deploy <tag> <prod-dir> <context>` and
> `just deploy-swarm <tag> <prod-dir>` are convenience wrappers around the compose/stack commands above,
> tuned to one maintainer's setup (a Docker context named `prod`, a `../minne-prod` layout, Swarm secrets
> created out of band). Read them as worked examples; do not assume they match your infrastructure.

Notes for any deployment:

- `API_BASE_URL` and `FRONTEND_BASE_URL` must both be the public https origin; the OAuth issuer and the
  MCP resource URL are derived from it, and production refuses an http issuer.
- `AUTH_PROVIDERS=github,oidc` for a public instance. `dev` signs everyone in as admin; production refuses
  to start with it (or with nothing set) unless `ALLOW_INSECURE_DEV_LOGIN=true`. Set `ALLOWED_USERS`
  before the first sign-in (the first account becomes admin).
- Embeddings: point `OPENAI_BASE_URL`/`EMBED_MODEL` at a local model; the vector column adapts to the
  model's size on first use.

## Example: Swarm behind Caddy with Matrix Authentication Service

One way to run Minne in production — Docker Swarm, caddy-docker-proxy, every credential as a Docker
secret, and Matrix Authentication Service (MAS) as the OIDC issuer. Treat it as **one deployment among
others**: swap Swarm for plain compose, Caddy for another proxy, and MAS for GitHub or any OIDC
provider, and the same image and settings apply.

`deploy/stack.swarm.example.yml` is a complete stack: the API (which runs migrations before it starts,
single replica, stop-first updates), Postgres pinned to the node labelled `minne.db=true`,
caddy-docker-proxy labels, the backup hook, and every credential as a Docker secret (`*_FILE` variables,
which the API and the migration runner both read). Set it up once:

```bash
mkdir ../minne-prod && cp deploy/stack.swarm.example.yml ../minne-prod/stack.yml \
  && cp deploy/stack.env.example ../minne-prod/stack.env   # edit both
docker node update --label-add minne.db=true <node>
printf '%s' 'postgresql://minne:<pw>@db:5432/minne' | docker secret create minne_database_url -
# … the other secrets listed in the stack file header
```

Then deploy (the `just deploy-swarm` recipe does this; or run the compose/stack command directly):

```bash
set -a; . ../minne-prod/stack.env; set +a
APP_VERSION=v1.0.0 docker stack deploy --with-registry-auth --prune -c ../minne-prod/stack.yml minne
```

Rollback is the same command with an older tag. The GitHub OAuth app's callback is
`https://<PUBLIC_HOST>/api/auth/github/callback`; the MAS client's redirect URI is
`https://<PUBLIC_HOST>/api/auth/oidc/callback`, with `OIDC_ISSUER_URL` = the MAS public base URL.
