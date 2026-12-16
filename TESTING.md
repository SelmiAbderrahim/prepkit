# Testing

Vitest covers units, components and database behaviour. Playwright covers the
built application in a browser.

## Services

```bash
make test-infra
```

This starts a disposable PostgreSQL on `127.0.0.1:55444` and Redis on
`127.0.0.1:56380`, without passwords and in memory only. Stop them with
`docker compose -f docker/compose/docker-compose.test.yml down`.

The database suites reset the schema. Never point them at a database you care
about.

## Unit and integration tests

```bash
export DATABASE_URL=postgres://app@127.0.0.1:55444/app
export TEST_DATABASE_URL=$DATABASE_URL
export REDIS_URL=redis://127.0.0.1:56380
export TEST_REDIS_URL=$REDIS_URL

pnpm test                                        # everything
pnpm exec vitest run src/lib/prepkit             # one folder
pnpm exec vitest run path/to/file.test.ts        # one file
```

Use a shell without your production `.env` values. Files run one after another
because the database suites share one schema. Without these variables the
database suites skip or fail, so a run without them proves little.

Tests live next to the code as `*.test.ts(x)`. A suite that needs PostgreSQL ends
in `.integration.test.ts`.

### Coverage

| Command | What it enforces |
| --- | --- |
| `pnpm test:prepkit-coverage` | 90% statements, functions and lines and 80% branches for the files in `quality/prepkit-source-manifest.json` |
| `pnpm test:coverage && pnpm test:diff-coverage` | Coverage of the lines that your branch changed in `src/` |

When you add or remove a file in the manifest, update
`src/lib/prepkit/identity.test.ts` too. `pnpm validate:prepkit-manifest` checks
the pair.

## Browser tests

The suite needs a build that contains the test-only sign-in route, a migrated
database and browsers:

```bash
pnpm exec playwright install --with-deps chromium webkit

export E2E_ENABLED=true
export E2E_SEED_SECRET=local-e2e-seed-secret-not-for-production
export BETTER_AUTH_SECRET=local-e2e-auth-secret-not-for-production
export PREPKIT_NEWSLETTER_SECRET=local-e2e-newsletter-secret-placeholder
export CI=1
export PLAYWRIGHT_BASE_URL=http://localhost:3150
export NEXT_PUBLIC_APP_URL=$PLAYWRIGHT_BASE_URL BETTER_AUTH_URL=$PLAYWRIGHT_BASE_URL

pnpm db:migrate
pnpm test:e2e --grep @smoke --retries=0
```

With `CI` set, Playwright builds the application and starts it on the port in
`PLAYWRIGHT_BASE_URL`. To reuse a server that already runs, also set
`PLAYWRIGHT_SKIP_WEBSERVER=1`. Use `localhost`, not `127.0.0.1`: the address must
match the one compiled into the build.

The accessibility sweep opens catalog pages and reads fixture records. Load both
once per database, in this order, because a Vitest run empties its database. The
catalog takes about 20 minutes:

```bash
pnpm exec vitest run src/server/prepkit/directory-pages.integration.test.ts
pnpm db:bootstrap
pnpm test:e2e --grep "@a11y|@budget" --grep-invert @prepkit-landing --retries=0
```

Projects: `chromium` (desktop), `webkit` (desktop) and `mobile` (phone layout on
Chromium). Add `--project=chromium` for a quick run.

| Tag | Scope |
| --- | --- |
| `@smoke` | Server-rendered pages and API contracts, in English and Arabic |
| `@a11y` | axe checks, zero violations |
| `@budget` | Decoded HTML size of search and listing pages |
| `@link-check` | Sitemap and internal links answer 200 |

Other specs cover one feature each. Their header comment names the data and
variables they need.

### Visual snapshots

Baselines sit beside their spec in `*-snapshots/`. They depend on the platform
and fonts, so create them on Linux. After an intended visual change:

```bash
pnpm test:e2e <spec> --project=chromium --update-snapshots
```

Look at every changed image before you commit it.

### Lighthouse

`pnpm lhci` measures a build that is ready in `.next` on desktop and mobile. It
needs the fixture records and the variables above with port 3150.

## Continuous integration

| Job in `ci.yml` | Local equivalent |
| --- | --- |
| `check` | `pnpm typecheck`, `pnpm lint`, the `guard:*` and `i18n:*` scripts, `pnpm notices:check` |
| `unit` | `pnpm db:migrate && pnpm test:coverage` |
| `coverage` | `pnpm test:prepkit-coverage`, `pnpm test:diff-coverage` |
| `build` | `pnpm build`, then `docker build .` |
| `e2e` | the `@smoke` and `@a11y` commands above |
| `security` | `gitleaks dir .` and `pnpm audit --prod --audit-level=high` |

`ci-ok` passes only when all of them do.

## Writing tests

- Fix the clock and the time zone (UTC). Do not depend on today's date.
- Mock at the network edge. No test calls Resend, an AI provider or a
  source repository.
- Use made-up names, `example.com` or `.invalid` addresses, and obviously fake
  keys.
- For an owned resource, test signed out, the owner, another member and the
  wrong role.
- For a mutation or webhook, test the retry.
- Do not lower a threshold, skip a suite or accept a snapshot to get a green run.
