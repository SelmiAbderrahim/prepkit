# syntax=docker/dockerfile:1.7

# ─── deps ────────────────────────────────────────────────────────────────────
FROM node:26-alpine AS deps
RUN apk add --no-cache libc6-compat && corepack enable
WORKDIR /app
ENV PNPM_HOME=/pnpm PATH=/pnpm/node_modules/.bin:$PATH

COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* ./
COPY patches ./patches
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ─── migrator ────────────────────────────────────────────────────────────────
FROM deps AS migrator
COPY drizzle ./drizzle
COPY scripts/migrate.mjs ./scripts/migrate.mjs
CMD ["pnpm", "db:migrate"]

# ─── qa ──────────────────────────────────────────────────────────────────────
FROM deps AS qa
RUN apk add --no-cache git
COPY . .
ENV SKIP_ENV_VALIDATION=true
CMD ["pnpm", "test"]

# Dedicated operator job; never requires host access to production credentials.
FROM deps AS support-worker
COPY src ./src
COPY messages ./messages
COPY tsconfig.json ./tsconfig.json
COPY scripts/run-prepkit-ingestion.mjs scripts/prepkit-support-maintenance.ts ./scripts/
RUN node --input-type=module -e 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const {build}=require(require.resolve("esbuild",{paths:[require.resolve("drizzle-kit")]})); await build({entryPoints:["scripts/prepkit-support-maintenance.ts"],bundle:true,platform:"node",format:"esm",packages:"external",outfile:"support-maintenance.mjs",alias:{"server-only":"./src/test/server-only-shim.ts"},banner:{js:`import { createRequire } from "node:module"; const require = createRequire(import.meta.url);`}});'
ENV NODE_ENV=production SKIP_ENV_VALIDATION=true
USER node
CMD ["node", "support-maintenance.mjs"]

# ─── builder ─────────────────────────────────────────────────────────────────
FROM node:26-alpine AS builder
RUN corepack enable
WORKDIR /app
ENV PNPM_HOME=/pnpm PATH=/pnpm/node_modules/.bin:$PATH \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* is inlined at build time and .env is dockerignored, so the
# canonical host must arrive as a build arg or the sitemap bakes localhost.
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
# Next chooses whether `route.e2e.ts` is a page extension while compiling.
# Compose supplies this build arg; declaring it here is what makes that value
# reach `next.config.mjs`. Empty remains the production-safe default.
ARG E2E_ENABLED=
ENV E2E_ENABLED=${E2E_ENABLED}
# `generateStaticParams` queries the directory tables while `pnpm build` collects
# page data, so the build needs a migrated database. Pass a throwaway one (see
# docker/compose/docker-compose.prod.yml); never a production URL. The builder
# stage is discarded, so this value does not reach the runner image.
ARG DATABASE_URL=
ENV DATABASE_URL=${DATABASE_URL}
ENV NODE_ENV=production
RUN pnpm build

# ─── runner ──────────────────────────────────────────────────────────────────
FROM node:26-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/messages ./messages

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]
