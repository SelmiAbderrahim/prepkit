<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/prepkit/wordmark-dark.svg">
  <img src="public/brand/prepkit/wordmark-light.svg" alt="PrepKit" height="48">
</picture>

A free, open-source directory and practice tool for software engineering
interviews.

[![CI](https://github.com/SelmiAbderrahim/prepkit/actions/workflows/ci.yml/badge.svg)](https://github.com/SelmiAbderrahim/prepkit/actions/workflows/ci.yml)
[![CodeQL](https://github.com/SelmiAbderrahim/prepkit/actions/workflows/codeql.yml/badge.svg)](https://github.com/SelmiAbderrahim/prepkit/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/SelmiAbderrahim/prepkit)](https://github.com/SelmiAbderrahim/prepkit/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)

[prepkit.dev](https://prepkit.dev) · [Self-hosting](docs/self-hosting.md) · [Contributing](CONTRIBUTING.md)

<img src="docs/assets/landing.png" alt="PrepKit home page with a sample interview report that quotes the answer" width="820">

</div>

## Status

PrepKit is in active development and before 1.0. Minor versions can contain
breaking changes; read the [changelog](CHANGELOG.md) before you upgrade.

## Features

- **Directory.** Search and filter interview resources, each with its source,
  licence and attribution.
- **Roadmaps.** Step-by-step paths for engineering roles, with saved progress,
  short starter tracks and a path picker.
- **Questions and flashcards.** Practice questions written for PrepKit, plus
  links to well-known problems.
- **Company AI policies.** What each company says about AI in interviews, dated and
  sourced. Missing evidence shows as unknown.
- **Practice interviewer.** Text interviews on your own AI provider key. The key
  stays in your browser.
- **Eight languages.** English, Spanish, French, German, Arabic, Russian, Chinese
  and Japanese.
- **Nothing for sale.** No plans, payments, analytics or tracking scripts.

Sign-in email needs a Resend account. Four features are off until you set their
`PREPKIT_FEATURE_*` switch: preparation for a specific job, drills from weak
answers, policy change alerts and AI-allowed rounds. There is no admin interface:
an operator manages content with the seed and ingestion commands and reviews
submissions in the database.

## Tech stack

- **Application:** Next.js (App Router, Server Components), React, TypeScript, tRPC
- **Data:** PostgreSQL 16 with Drizzle ORM, Redis 7
- **Accounts:** better-auth
- **Interface:** Tailwind CSS, next-intl
- **Tests:** Vitest, Playwright, axe
- **Delivery:** one standalone Docker image

## Quick start

You need Node.js 22, [pnpm](https://pnpm.io) 9 (`corepack enable`), Docker with
Compose v2, and GNU Make.

```bash
git clone https://github.com/SelmiAbderrahim/prepkit.git
cd prepkit
pnpm install
cp .env.example .env

make services        # PostgreSQL on 5432 and Redis on 6379
pnpm db:bootstrap    # migrations and the starter catalog
pnpm dev
```

Open <http://localhost:3000>. The first bootstrap can take about 20 minutes,
because it loads the whole catalog in one transaction. It is safe to run again.
If a port is taken, change `POSTGRES_PORT`, `REDIS_PORT` and the two URLs in
`.env`.

Without a Resend key no email is sent, so you cannot sign in with a link until
you set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. Everything public works.

## Configuration

The values in `.env.example` are enough for local work. Before you expose an
install, replace these:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Public origin, used in links and canonical URLs |
| `BETTER_AUTH_SECRET` | Signs sessions (`openssl rand -hex 32`) |
| `DATABASE_URL`, `POSTGRES_PASSWORD` | PostgreSQL |
| `REDIS_URL` | Redis |

[.env.example](.env.example) explains every variable, and the
[self-hosting guide](docs/self-hosting.md) covers production.

## Development

```bash
pnpm dev             # development server
pnpm typecheck       # TypeScript
pnpm lint            # Biome
make test-infra      # test database and Redis
pnpm test            # Vitest, see TESTING.md for its variables
pnpm i18n:parity     # translation keys match in all languages
```

## Documentation

- [Architecture](ARCHITECTURE.md) and [domain contract](docs/prepkit-domain.md)
- [Self-hosting](docs/self-hosting.md) and [support mail](docs/support.md)
- [Testing](TESTING.md) and [styling](STYLES.md)
- [Content licensing](docs/content-licensing.md) and [AI keys](docs/byok-ai.md)

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). For questions, see
[SUPPORT.md](SUPPORT.md). Report a vulnerability privately, as
[SECURITY.md](SECURITY.md) explains.

## Licence

The code is licensed under [AGPL-3.0-only](LICENSE). If you run a modified version
for others over a network, you must offer them its source.

Third-party content in this repository keeps its own licence. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
