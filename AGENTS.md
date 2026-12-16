# PrepKit contributor guide

Rules for people and coding agents who change this repository. Setup and
commands are in [CONTRIBUTING.md](CONTRIBUTING.md) and [TESTING.md](TESTING.md).

## The product

PrepKit is a free, curated directory for software engineering interviews, with
role roadmaps, practice questions, dated company AI policies, saved progress and
a text practice interviewer that runs on the member's own AI key. Every member
gets every feature. There are no payments, no analytics and no admin console; do
not add one without an issue first.

[docs/prepkit-domain.md](docs/prepkit-domain.md) is the contract for the data,
the state machines and the limits. Read the section for your area before you
change it, and update it in the same pull request.

## Stack

Next.js App Router with React Server Components, strict TypeScript, tRPC,
Drizzle ORM, PostgreSQL, Redis, better-auth, Tailwind CSS, next-intl, Vitest,
Playwright and one standalone Docker image. Changes that replace one of these
need an issue first.

```text
src/app/[locale]/     pages: public and member
src/app/api/          tRPC, auth, webhooks, health checks
src/components/       UI; prepkit/ holds the product components
src/server/trpc/      API context, access builders, routers
src/server/prepkit/   domain services
src/server/db/        Drizzle schema and client
src/lib/              shared logic, i18n, SEO, security
messages/             eight locale catalogs
data/prepkit-seed/    reviewed seed content
drizzle/              migrations
scripts/              guards, seeding and scheduled jobs
```

## Rules

**Server first.** A route is a Server Component. Put `"use client"` on the
smallest interactive leaf. Never import `src/server/**` or
`src/lib/trpc/server-caller.ts` into a client component. Budgets: LCP under
2.5 s, CLS under 0.1, TBT under 200 ms.

**SEO on every public page.** Export a title, a description and a canonical. The
origin comes from `NEXT_PUBLIC_APP_URL` through `siteConfig.url`; never hard-code
a host. Use the JSON-LD builders and the sitemap and alternate helpers in
`src/lib/seo/`.

**Eight locales.** `en`, `es`, `fr`, `de`, `ar`, `ru`, `zh`, `ja`. Add every
string and error to all eight in the same change. Arabic is right to left, so use
logical classes (`ms-*`, `text-start`). Imported content keeps its source
language.

**Authorization.** Use the least privileged tRPC builder. Filter every owned row
by `ctx.session.user.id` and never accept a user id from the client. Guest
submissions use an unguessable status token. See
[the router guide](src/server/trpc/routers/README.md).

**State and retries.** Model long flows as explicit state machines. Every
mutation and webhook is idempotent. An amount of money, such as a salary, is an
integer in minor units with an ISO currency. Keep the append-only audit records
for editorial changes, moderation and ingestion.

**Migrations.** Generate them with `pnpm db:generate`, read the SQL, and commit
it. Never edit or delete a migration that was released. A few tables at the end
of the schema are unused and stay so that existing databases migrate.

**Environment.** Validate each variable in `src/lib/env.ts` and document it with
a placeholder in `.env.example`.

**Secrets and personal data.** Never log, trace, return or commit tokens,
provider keys, interview text, résumés or personal data.

**Content rights.** Follow [docs/content-licensing.md](docs/content-licensing.md).
Every derived record stores its source repository, commit, licence and sync date,
and every derived page shows attribution without a sign-in. Do not scrape
rendered sites. roadmap.sh and NeetCode are link only.

**AI keys.** Follow [docs/byok-ai.md](docs/byok-ai.md). The key stays in the
browser and goes straight to the provider. It never reaches a PrepKit server.
The interviewer is for practice, not for help during a live interview.

**Honest claims.** No invented users, reviews, numbers or outcomes. Company AI
policies need a date and a source; without evidence the state is "unknown".
Label sponsorship and affiliate links.

**Limits.** Features are not limited by plan. Rate limits against abuse live in
`src/server/prepkit/rate-limits.ts`, and the server enforces them.

## Before you open a pull request

```bash
pnpm typecheck
pnpm lint
pnpm i18n:parity
pnpm test
git diff --check
```

Production sources under test are listed in
`quality/prepkit-source-manifest.json`. When you add or remove a module there,
update `src/lib/prepkit/identity.test.ts` in the same change. Use
[Conventional Commits](https://www.conventionalcommits.org).
