# Architecture

PrepKit is one Next.js application backed by PostgreSQL and Redis. Pages are
rendered on the server so that the directory is fast and crawlable.

```text
browser ── reverse proxy ── Next.js (pages, tRPC, auth, webhooks) ── PostgreSQL
   │                              │                                └─ Redis
   │                              └─ Resend (email)
   └── the member's AI provider (practice interviewer, direct)

scheduler ── scripts/ (ingestion, support mail, notifications, retention)
```

## Layers

| Layer | Path | Responsibility |
| --- | --- | --- |
| Pages | `src/app/[locale]` | Server Components that read through a server-side tRPC caller |
| API | `src/server/trpc` | Input validation, access control, rate limits, translated errors |
| Services | `src/server/prepkit` | Domain rules, transactions, audit records |
| Shared logic | `src/lib` | Pure functions, schemas, i18n, SEO, security helpers |
| Data | `src/server/db`, `drizzle` | Schema, client and migrations |
| Jobs | `scripts` | Seeding and scheduled work, run outside the web process |

## Decisions worth knowing

- **The web process never fetches source repositories.** A scheduled
  job does. Each derived record keeps its repository, commit and licence.
- **AI calls go from the browser to the provider.** The server stores transcripts
  and reports but never receives a provider key
  ([docs/byok-ai.md](docs/byok-ai.md)).
- **Every member has the same access.** There are no plans and no admin pages.
  Only rate limits bound use.
- **Redis is replaceable.** It holds rate limits, short caches and the IndexNow
  queue. Without `REDIS_URL` the application uses an in-process store, which is
  correct for a single process only.
- **Caching is decided per request.** Anonymous public pages send a short shared
  cache header; every other response is private.
- **Feature switches fail closed.** Targeted preparation, the weakness loop,
  policy change alerts and AI-allowed rounds need `PREPKIT_FEATURE_*=true`. While
  a switch is off there is no entry point and the API answers `NOT_FOUND`.
- **Roles live in `prepkit_member_roles`.** A role lets an account answer support
  requests by email. The session copy is never trusted.

## Further reading

- [Domain contract](docs/prepkit-domain.md): entities, states and limits
- [Router guide](src/server/trpc/routers/README.md): API conventions
- [Design system](docs/prepkit-design-system.md) and [STYLES.md](STYLES.md)
- [Self-hosting](docs/self-hosting.md): deployment, jobs and backups
- [Testing](TESTING.md)
