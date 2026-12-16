# Self-hosting PrepKit

This guide covers a single-server production install with Docker Compose. For
local development, use the quick start in the [README](../README.md).

## What you need

- A Linux server with Docker, Docker Compose v2, GNU Make and Node.js 22.
- A domain name and a reverse proxy that terminates TLS.
- A [Resend](https://resend.com) account with a verified sending domain. Email
  links are the main way to sign in.

## Licence duty

PrepKit's code is under AGPL-3.0. If people use your modified version over a
network, section 13 requires you to offer them its source. Set
`PREPKIT_SOURCE_REPOSITORY_URL` to your public repository and the footer links
to it. Third-party content keeps its own licence, so keep the attribution that
each page shows.

## Configure

```bash
cp .env.example .env
chmod 600 .env
```

`.env.example` explains every variable. A production install needs these:

| Variable | Value |
| --- | --- |
| `ENVIRONMENT` | `prod`. Makes `make rebuild` and `make restart` act on the production stack and blocks the development stack. |
| `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL` | Your public HTTPS origin, without a trailing slash. The first is compiled into the build. |
| `BETTER_AUTH_SECRET`, `PII_ENCRYPTION_KEY` | `openssl rand -hex 32` for each. |
| `POSTGRES_PASSWORD` | `openssl rand -hex 24`. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | From Resend. |
| `TRUSTED_PROXY_HOPS` | The number of proxies in front of the application. |

`PREPKIT_DEPLOY_TARGET` decides how strict the deploy is:

- `production` (the default in the production compose file) also requires the
  operator facts that the legal pages publish.
- `preview` skips that check. Use it while you evaluate PrepKit.

The server refuses to serve without `RESEND_API_KEY` and `RESEND_FROM_EMAIL`:
every route answers 500. Never unset them to switch a
feature off; use the switches below.

## Deploy

```bash
make deploy
```

The command checks the configuration, builds the images against a temporary
database, starts PostgreSQL and Redis, applies migrations and starts the web
container on `127.0.0.1:${WEB_PORT:-3100}`. Run it again after each update.

The database starts empty. Build the jobs image, then load the starter catalog:

```bash
docker build --target qa -t prepkit-jobs .
docker run --rm --network prepkit-network --env-file .env \
  -e DATABASE_URL="postgres://app:YOUR_POSTGRES_PASSWORD@postgres:5432/app" \
  prepkit-jobs pnpm db:bootstrap
```

### Roles

PrepKit has no admin pages. A row in `prepkit_member_roles` with the role
`moderator` or `admin` lets that person answer support requests by email, as
[support.md](support.md) explains. Sign in once so that the account exists, then
grant the role in the database:

```bash
docker exec -it prepkit-postgres psql -U app -d app -c \
  "insert into prepkit_member_roles (user_id, role)
   select id, 'admin' from users where email = 'you@example.com'"
```

## Manage content

- **Catalog.** Edit the files in `data/prepkit-seed/` and run
  `pnpm db:bootstrap` again, or run the ingestion job below.
- **Submissions and reports.** They wait in `prepkit_submissions` and
  `prepkit_item_reports`. Review them with SQL or `pnpm db:studio`. The
  functions in `src/server/prepkit/submissions.ts` approve or reject a submission
  with its audit record, and you can call them from a script of your own.
- **Accounts.** An open row in `prepkit_member_suspensions` ends that person's
  access. Set `lifted_at` to restore it.

## Reverse proxy

Forward every path to the web container and keep these rules:

- Replace `X-Real-IP` with the peer address, append to `X-Forwarded-For`, and
  send `X-Forwarded-Proto`.
- Set `TRUSTED_PROXY_HOPS` to the number of proxies: 1 for one nginx, 2 with a
  CDN in front of it. Rate limits use this address. A low number lets callers
  forge it; a high number loses it.
- Do not log query strings. Sign-in and unsubscribe links carry tokens there.
- Limit the request body size and the request rate on `/api/auth`.
- If the proxy keeps idle connections open for more than five seconds, set
  `KEEP_ALIVE_TIMEOUT` (milliseconds) on the web container above that time.
  Otherwise a reused connection can end in a 502.

`docker/nginx/nginx.conf` is a working example.
`docker/nginx/prepkit-public-cache.conf.example` adds an optional cache for
anonymous pages.

`GET /api/readyz` answers 200 when PostgreSQL and Redis respond and 503 when one
does not. Use it to take an instance out of rotation, not to restart it.

## Scheduled jobs

The web container runs no background work. Run these from cron or another
scheduler. Each command is safe to repeat.

| Job | Command | Suggested interval | Extra variables |
| --- | --- | --- | --- |
| Support mail retries and ticket cleanup | See [support.md](support.md) | Every 5 minutes | `RESEND_*`, `SUPPORT_*`, `APP_URL` |
| Member notifications | `pnpm notifications:run` | Hourly | `RESEND_*`, `PREPKIT_FEATURE_*`, `PREPKIT_NOTIFICATIONS_SEND` |
| Submission badge checks | `pnpm submissions:check-badges` | Every 6 hours | none |
| Newsletter retention | `pnpm newsletter:retention` | Daily | none |
| Listing link health | `pnpm seed:prepkit links` | Weekly | none |
| Source ingestion | `pnpm ingest:prepkit --sources=all --trigger=schedule` | Daily | `PREPKIT_GITHUB_TOKEN` (optional) |
| IndexNow | `node scripts/run-prepkit-ingestion.mjs scripts/prepkit-indexnow.ts` | Every 5 minutes | `PREPKIT_INDEXNOW_KEY`, `REDIS_URL` |

Every job needs `DATABASE_URL`, except IndexNow, which reads a Redis queue. Run
each one in the jobs image on the production network. This example works for any
row:

```bash
docker run --rm --network prepkit-network --env-file .env \
  -e DATABASE_URL="postgres://app:YOUR_POSTGRES_PASSWORD@postgres:5432/app" \
  -e REDIS_URL=redis://redis:6379 \
  prepkit-jobs pnpm newsletter:retention
```

Rebuild the jobs image after each update.

## Optional services

| Service | Variables | Without it |
| --- | --- | --- |
| GitHub and Google sign-in | `GITHUB_*`, `GOOGLE_*` | No button appears. |
| Inbound support email | `SUPPORT_INBOUND_ENABLED`, `RESEND_WEBHOOK_SECRET` | Members still open tickets on the site. |

Features behind a switch start with `PREPKIT_FEATURE_`. Set one to `true` and
run `make restart`.

## Backups

Dump the database on a schedule and store the file off the server:

```bash
docker exec prepkit-postgres pg_dump -U app -d app -Fc > prepkit-$(date +%F).dump
sha256sum prepkit-$(date +%F).dump
```

Test a restore into a scratch database from time to time. Redis holds rate
limits, short caches and the IndexNow queue; losing it costs no member data.
Keep a separate copy of `.env`. A new `BETTER_AUTH_SECRET` signs everyone out
and breaks sign-in and newsletter links that were already sent.

## Upgrades and rollback

1. Read [CHANGELOG.md](../CHANGELOG.md). Before 1.0, a minor version can break
   things.
2. Take a backup.
3. Tag the running image so that you can return to it:
   `docker tag prepkit-web:latest prepkit-web:previous`.
4. Pull the release and run `make deploy`.

Migrations only move forward. To roll back the application, tag
`prepkit-web:previous` as `latest` and run `make restart`; the web container
keeps no state. To undo a migration, restore the backup into a scratch database
first and compare before you replace anything.
