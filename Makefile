# ============================================
# PrepKit: Docker orchestration
# ============================================
# One Next.js standalone image plus PostgreSQL and Redis. For day-to-day work
# run `make services` and `pnpm dev`; `make build` runs the production image
# locally; `make deploy` is the production path (docs/self-hosting.md).

-include .env
export

COMPOSE_FILE := docker/compose/docker-compose.yml
TEST_COMPOSE_FILE := docker/compose/docker-compose.test.yml
ENV_FILE     := .env
# Make preserves dotenv quotes when exporting values. Let Compose parse its
# env file instead; keep command-line overrides and deployment-only variables.
COMPOSE_ENV_KEYS := $(shell sed -n 's/^[[:space:]]*\([A-Za-z_][A-Za-z0-9_]*\)[[:space:]]*=.*/\1/p' .env 2>/dev/null)
COMPOSE_ENV_UNSET := $(foreach key,$(filter-out RESTART_POLICY PREPKIT_BUILD_DATABASE_URL,$(COMPOSE_ENV_KEYS)),$(if $(filter file,$(origin $(key))),-u $(key)))
DC           := env $(COMPOSE_ENV_UNSET) DOCKER_BUILDKIT=1 COMPOSE_DOCKER_CLI_BUILD=1 docker compose

# With ENVIRONMENT=prod the dev stack must not run: its fixed `app-*` names and
# host ports can collide with other projects and with the isolated `prepkit`
# stack. There, `rebuild` and `restart` drive the production stack and the
# dev-stack targets refuse.
PROD := $(filter prod,$(ENVIRONMENT))

ifeq ($(ENVIRONMENT),prod)
  RESTART_POLICY := always
  ENV_LABEL      := production
else
  RESTART_POLICY := unless-stopped
  ENV_LABEL      := development
endif

.DEFAULT_GOAL := help

# ── Lifecycle ────────────────────────────────────────────────────────────────

.PHONY: services
services: ensure-network ## Start PostgreSQL and Redis for local development
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) up -d --wait postgres redis

.PHONY: start
start: ensure-network ## Start web + postgres + redis (no rebuild)
	@echo "🚀 Starting stack ($(ENV_LABEL))..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) up -d

# The build renders pages from the database, so it needs a migrated one first.
.PHONY: build
build: services migrate ## Migrate, then build and start the standalone image
	@echo "🔨 Building Next.js standalone image..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) up -d --build web
	@echo "✅ Image built and started."

.PHONY: rebuild
rebuild: $(if $(PROD),deploy,ensure-network) ## Rebuild the web image and recreate it (prod: runs `make deploy`)
ifndef PROD
	@echo "🔁 Rebuilding Next.js standalone image without cache..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) build --no-cache web
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) up -d --force-recreate web
	@echo "✅ Image rebuilt from scratch and restarted."
endif

# Production deploy. Uses the isolated
# `prepkit` compose project (never the dev COMPOSE_FILE above, whose names and
# volumes collide with other stacks). `pnpm build` needs a migrated database,
# so the image is built against a throwaway Postgres on loopback, which is
# removed afterwards even when the build fails.
PROD_COMPOSE  := $(DC) -f docker/compose/docker-compose.prod.yml --env-file $(ENV_FILE)
BUILD_PG      := prepkit-build-pg
BUILD_PG_PORT := 55433
BUILD_DB_URL  := postgres://build@127.0.0.1:$(BUILD_PG_PORT)/build
WAIT_PROD_WEB := until [ "$$(docker inspect -f '{{.State.Health.Status}}' prepkit-web)" != starting ]; do sleep 3; done; \
	status=$$(docker inspect -f '{{.State.Health.Status}}' prepkit-web); \
	if [ "$$status" = healthy ]; then echo "✅ prepkit-web healthy."; else echo "❌ prepkit-web $$status"; exit 1; fi

.PHONY: deploy
deploy: ## Production: build images, migrate, and (re)start the isolated prepkit stack
	@test -f $(ENV_FILE) || { echo "❌ $(ENV_FILE) missing"; exit 1; }
	@# docker-compose.prod.yml mounts .geoip. Create it here, or Docker does so
	@# as root.
	@mkdir -p .geoip
ifeq ($(PREPKIT_DEPLOY_TARGET),preview)
	@echo "⚠️  PREPKIT_DEPLOY_TARGET=preview: skipping the production preflight (scripts/check-prepkit-legal.mjs --deploy-env);"
	@echo "    the boot guard will not require the operator legal facts (src/lib/prepkit/operator-fields.ts)."
else
	@echo "🔎 Production preflight (operator legal facts)..."
	node scripts/check-prepkit-legal.mjs --deploy-env $(ENV_FILE)
endif
	@echo "🔨 Building migrator image..."
	$(PROD_COMPOSE) --profile tools build migrate
	@echo "🗄️  Building web image against a throwaway database..."
	@set -e; \
	docker rm -f $(BUILD_PG) >/dev/null 2>&1 || true; \
	trap 'docker rm -f $(BUILD_PG) >/dev/null 2>&1 || true' EXIT; \
	docker run -d --name $(BUILD_PG) -p 127.0.0.1:$(BUILD_PG_PORT):5432 --tmpfs /var/lib/postgresql/data \
	  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=build -e POSTGRES_DB=build postgres:16-alpine >/dev/null; \
	until docker exec $(BUILD_PG) pg_isready -h 127.0.0.1 -U build -d build >/dev/null 2>&1; do sleep 1; done; \
	docker run --rm --network host -e DATABASE_URL=$(BUILD_DB_URL) prepkit-migrate:latest; \
	PREPKIT_BUILD_DATABASE_URL=$(BUILD_DB_URL) $(PROD_COMPOSE) build web
	@echo "🚀 Starting postgres + redis, migrating, starting web..."
	$(PROD_COMPOSE) up -d postgres redis
	$(PROD_COMPOSE) --profile tools run --rm migrate
	$(PROD_COMPOSE) up -d web
	@$(WAIT_PROD_WEB)

.PHONY: stop
stop: dev-only ## Stop all services
	@echo "🛑 Stopping..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) down

.PHONY: restart
restart: $(if $(PROD),,stop start) ## Restart (no rebuild; prod: recreate prepkit-web)
ifdef PROD
	$(PROD_COMPOSE) up -d --no-deps --force-recreate web
	@$(WAIT_PROD_WEB)
endif

.PHONY: logs
logs: ## Tail logs from all services
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) logs -f

.PHONY: logs-web
logs-web: ## Tail web logs
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) logs -f web

.PHONY: status
status: ## Show service status
	@echo "📋 Status ($(ENV_LABEL)):"
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) ps

# ── Database ─────────────────────────────────────────────────────────────────

.PHONY: migrate
migrate: dev-only ## Apply Drizzle migrations to the local database
	@echo "🗃️  Running migrations..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) --profile tools run --rm --build -T migrate

.PHONY: db-generate
db-generate: dev-only ## Generate a new Drizzle migration from schema changes
	@echo "🛠  Generating migration..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) exec web pnpm db:generate

.PHONY: db-push
db-push: dev-only ## Push schema directly (dev only — no migration file)
	@echo "⚠️  Pushing schema (dev only)..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) exec web pnpm db:push

.PHONY: db-studio
db-studio: dev-only ## Open Drizzle Studio
	@echo "🎨 Opening Drizzle Studio..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) exec web pnpm db:studio

.PHONY: test-infra
test-infra: ## Start isolated disposable Postgres and Redis for host Vitest runs
	$(DC) -f $(TEST_COMPOSE_FILE) up -d test-postgres test-redis

.PHONY: shell-postgres
shell-postgres: ## Open psql shell
	docker exec -it app-postgres psql -U $(POSTGRES_USER) -d $(POSTGRES_DB)

.PHONY: shell-redis
shell-redis: ## Open redis-cli shell
	docker exec -it app-redis redis-cli

# ── Local dev (host) ─────────────────────────────────────────────────────────
# Use these for hot-reload iteration; the Docker image is for prod parity.

.PHONY: dev
dev: ## Run Next.js dev server with hot reload on the host
	pnpm dev

.PHONY: install
install: ## Install dependencies on the host
	pnpm install

.PHONY: typecheck
typecheck: ## TypeScript typecheck (host)
	pnpm typecheck

.PHONY: lint
lint: ## Lint + format check with Biome (host)
	pnpm lint

.PHONY: test
test: ## Run unit tests with Vitest (host)
	pnpm test

.PHONY: test-e2e
test-e2e: ## Run Playwright e2e tests (host)
	pnpm test:e2e

.PHONY: test-a11y
test-a11y: ## Run Playwright axe-core a11y sweep (host)
	pnpm test:a11y

.PHONY: test-coverage
test-coverage: ## Run Vitest with v8 coverage report (host)
	pnpm test:coverage

.PHONY: test-diff-coverage
test-diff-coverage: ## Enforce 100% coverage on lines this branch touched (host; run after test-coverage)
	pnpm test:diff-coverage

.PHONY: analyze
analyze: ## Build with bundle analyzer (host)
	ANALYZE=true pnpm build

.PHONY: lhci
lhci: ## Run Lighthouse CI against local budgets
	pnpm lhci

# ── Misc ─────────────────────────────────────────────────────────────────────

.PHONY: ensure-network dev-only
dev-only:
ifdef PROD
	@echo "❌ ENVIRONMENT=prod: the dev stack ($(COMPOSE_FILE)) must not run here. Use make deploy / make restart." >&2; exit 1
endif

ensure-network: dev-only ## Ensure Docker bridge network exists
	@docker network inspect app-network >/dev/null 2>&1 || \
		(echo "🌐 Creating bridge network 'app-network'..." && \
		docker network create --driver bridge app-network)

.PHONY: clean
clean: dev-only ## Remove all containers and volumes (WARNING: destroys data)
	@echo "🧹 Removing containers + volumes..."
	$(DC) -f $(COMPOSE_FILE) --env-file $(ENV_FILE) down -v

.PHONY: env-check
env-check: ## Check .env and show current mode
	@echo "🔍 Environment: $(ENV_LABEL)"
	@if [ -f .env ]; then echo "✅ .env found"; else echo "❌ .env missing — run: cp .env.example .env"; fi

.PHONY: help
help: ## Show this help message
	@echo ""
	@echo "PrepKit commands ($(ENV_LABEL))"
	@echo "============================="
	@echo ""
	@grep -hE '^[a-zA-Z_-]+:.*?## .*$$' $(filter-out %.env,$(MAKEFILE_LIST)) | sort | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-16s\033[0m %s\n", $$1, $$2}'
	@echo ""
	@echo "Local: make services, then make dev · Production: make deploy"
