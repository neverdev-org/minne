set dotenv-filename := ".env"

default:
	@just --list

# Local dev stack: Postgres (compose), API :4301 in watch mode, Vite :4300
dev *ARGS:
	scripts/dev.sh {{ARGS}}

build:
	npm run build

test:
	npm test

typecheck:
	npm run typecheck

migrate:
	npm run db:migrate -w @minne/api

# Build / push the image locally: `just image build`, `just image build push arm64`
image *COMMANDS:
	./docker.sh {{COMMANDS}}

# Boot the production image locally on http://localhost:4302 (dev override layer)
up-image:
	docker compose up -d --build api migrate

logs *APPS:
	docker compose logs -f {{APPS}}

psql:
	docker compose exec -it db psql -U minne -d minne

# Deploy VERSION (a release tag, e.g. v1.2.3) to a Docker context.
# PROD_DIR is a directory OUTSIDE this repo holding the prod layer: compose.prod.yml,
# .env and secrets/ (see deploy/ for examples). `--project-directory` makes compose
# resolve `env_file: .env` and `./secrets/*` against PROD_DIR, so the dev .env never
# reaches prod. Rollback is the same command with an older tag. Preview with:
#   docker --context prod compose --project-directory ../minne-prod -f compose.yml -f ../minne-prod/compose.prod.yml config
deploy VERSION PROD_DIR="../minne-prod" CONTEXT="prod":
	#!/usr/bin/env bash
	set -euo pipefail
	# `set dotenv-filename` exports the DEV .env into every recipe, and compose lets the
	# shell environment win over PROD_DIR/.env during ${VAR} interpolation. Unset every
	# key the dev .env defines so interpolation falls through to PROD_DIR/.env.
	while IFS='=' read -r key _; do
	  case "$key" in PATH|HOME|SHELL|USER) continue;; esac
	  [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] && unset "$key" || true
	done < <(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' .env 2>/dev/null || true)
	export APP_VERSION={{VERSION}}
	compose=(docker --context {{CONTEXT}} compose --project-directory {{PROD_DIR}} \
	  -f compose.yml -f {{PROD_DIR}}/compose.prod.yml)
	"${compose[@]}" pull api migrate
	"${compose[@]}" up -d api migrate
	"${compose[@]}" ps api

# Deploy VERSION to a Docker Swarm. PROD_DIR holds stack.yml + stack.env (see deploy/
# stack.swarm.example.yml and stack.env.example); secrets are created once with
# `docker secret create`. Point DOCKER_CONTEXT/DOCKER_HOST at a manager node first.
deploy-swarm VERSION PROD_DIR="../minne-prod" STACK="minne":
	#!/usr/bin/env bash
	set -euo pipefail
	set -a; . {{PROD_DIR}}/stack.env; set +a
	export APP_VERSION={{VERSION}}
	docker stack deploy --with-registry-auth --prune -c {{PROD_DIR}}/stack.yml {{STACK}}
	docker stack services {{STACK}}
