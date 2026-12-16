# tRPC routers

The application's internal API. `../root.ts` mounts every router. This file
lists the access level of the main procedures and the rules a new one must
follow. `docs/prepkit-domain.md` describes the data and state machines behind
them.

## Procedures

| Procedure | Builder | Notes |
| --- | --- | --- |
| `registries.*` | `publicProcedure` | Stable public vocabulary. Successful HTTP query responses cache for one hour and may serve stale content for one day while revalidating. |
| `listings.{search,detail,related,byCategory,byType}`, `companyQuestions.*`, `roadmaps.{bySlug,index,search}` | `publicProcedure` | Approved records only, with their attribution. |
| `submissions.{create,verifyGuest,status,resubmit,duplicateHint,verifyBadge}` | `publicProcedure` | Private-token submission flow. Creation is bot-defended, rate limited, HTTPS only and deduplicated. Guest drafts need inbox verification before review. |
| `growth.*` | `publicProcedure` | Newsletter sign-up, confirmation, preferences and unsubscribe through signed tokens. |
| `roadmaps.{toggleFavorite,favoriteState,favorites,setNodeComplete,progress,mergeGuestState,memberListings,setMemberListing}` | `protectedProcedure` | The session member's favorites, versioned progress, own resources, and the idempotent guest-state union. |
| `listings.{upvoteState,setUpvote}` | `protectedProcedure` | Explicit desired state; the vote row and the `upvotes` counter change in one transaction, so a retry cannot count twice. |
| `submissions.report`, `legalReports.create` | `protectedProcedure` | Report a problem, suggest an edit or ask for a correction. It never edits the item. Idempotent per member `requestId`. |
| `account.*`, `support.*`, `flashcards.*`, `guide.*`, `interview.*` | `protectedProcedure` | The session member's own data. |
| `members.access` | `protectedProcedure` | The feature switches that are on. |
| `jobs.*`, `drills.*`, `rounds.*`, `companyChanges.*` | `featureProcedure` | Member features behind a `PREPKIT_FEATURE_*` switch. |

## Access builders

Use the least privileged builder from `../init.ts`:

- `publicProcedure`: no session. Directory browsing and public pages.
- `protectedProcedure`: a valid, unexpired session resolved on the server. It
  fails closed with a translated `UNAUTHORIZED` and the hint `SIGN_IN_REQUIRED`.
- `featureProcedure(feature)`: `protectedProcedure` for a switchable feature. It
  answers `NOT_FOUND` while the switch is off.

There is no staff builder: no procedure edits editorial content or decides a
submission. Seed and ingestion commands do that through the domain services. Do
not read a role from input, headers or the session.

## Rules

1. **Scope every owned row.** Filter by `ctx.session.user.id`. Never accept a
   user id from the client. A row that belongs to someone else reads as
   `NOT_FOUND`, so its existence does not leak.
2. **Translate errors.** `TRPCError.message` is always `ctx.t("key")`. Add the
   key to `src/lib/i18n/errors.ts` and to all eight `messages/*.json` files.
3. **Money is an integer in minor units** with an ISO currency.
4. **Make every mutation idempotent.** Take a request id or idempotency key,
   scope it to the actor, and return the first result on a retry. The same key
   with different input is a `CONFLICT`.
5. **Page with opaque cursors.** Lists take `{ cursor, limit }` and return
   `{ items, nextCursor }`. Use `timeCursorInputSchema` for newest-first lists,
   because timestamps are not unique. A malformed cursor is a `BAD_REQUEST`.
6. **Bound every input.** Give each string and array a maximum.

## Adding a procedure

1. Define strict zod input and output schemas. Reuse the helpers in `shared.ts`.
2. Pick the builder and add a rate limit scope for writes.
3. Test the validation, the access boundary (signed out, another member) and the behaviour against a database.

## Roadmap and saved-work API

`roadmaps.bySlug({ slug })` returns one approved roadmap as a complete ordered tree.
Each node includes ordered listing, question, or external-link resources with public
attribution. `roadmaps.index({ roleId?, topicId?, limit? })` returns up to 100 approved
roadmaps for programmatic pages.

`toggleFavorite` takes an explicit `favorite` boolean, so a retry cannot reverse the
state twice. `favorites` requires one target type and returns newest-first keyset pages.
`setNodeComplete` requires the roadmap, node, desired state, expected progress version,
and request ID. `progress` reads one roadmap or all of the caller's progress rows.

`mergeGuestState` accepts version 1 of the `prepkit:guest-state` contract documented in
the domain file. It unions valid favorites and completed nodes in one transaction,
never deletes server state, and is idempotent by request ID and payload hash.

## Listing API

`listings.search` accepts optional query, type, category, topic, role, difficulty,
price and programming-language filters, limit (1–100, default 20), and cursor.
`byCategory` requires category; `byType` requires type; both return the same
`{ items, facets, total, nextCursor }` contract. Facets are conjunctive counts
before pagination, sorted by facet/value. `detail({ slug })` returns one approved
listing. `related({ slug, limit })` returns approved listings sharing a category,
excluding the anchor, with a limit of 1–20 (default 6). All five are public and
include license, source provenance and attribution. No public response includes
submitter, moderation reason or private audit fields.

Errors are localized in all eight locales: invalid data/rights/transition is
BAD_REQUEST, missing or unpublished detail is NOT_FOUND, a stale cursor is
CONFLICT, and exhausted budgets are TOO_MANY_REQUESTS. Refresh on conflict and
preserve the visitor's filters. Never expose raw SQL or validator messages.

The domain contract's “Listing directory and search” section specifies schema,
license enforcement, transitions, A/B/C weights, ranking, cache keys/invalidation,
facets, and version-1 base64url keyset cursors.

## Submission API

`submissions.create` accepts a strict proposed listing, `free_with_badge`,
`paid`, or `sponsored`, a locale, optional guest email, and optional bot token.
It returns either a new private status token or a typed duplicate target. A
verified signed-in member reaches `pending`; a guest receives a one-time code
and remains `draft` until `verifyGuest`. `status` and `resubmit` require the
unguessable status token and never accept a user ID. A requested-change row may
be updated and returned to the queue without losing its audit history.

`decideSubmission` in the domain service records a decision for a moderator or admin
actor, but no procedure exposes it.

`verifyBadge` runs the same SSRF-safe check as the bounded background worker.
Run `pnpm submissions:check-badges` from the scheduled Docker job to process due
rows. Passing badges are due in seven days; missing or errored checks retry in
24 hours. A disappeared badge sets `badgeReviewRequired` and appends evidence;
it never retires or deletes a listing.

Submission errors use the localized `submission*` keys. Creation has separate
per-IP and per-identity budgets and uses the shared bot-defense provider. Public
URLs must remain HTTPS and resolve only to public addresses. Email decisions are
sent after commit through the existing Resend pipeline and do not expose the
moderator identity.

## Company and question API

`companyQuestions.companyBySlug` returns an approved company with ordered rounds,
salary evidence, policy source/date/status, computed `policyStale`, the
recruiter-confirmation translation key, and approved related questions with
front-loaded direct answers. `companyQuestions.companies` supports an optional
`allowsAI` filter and bounded search. Every company carries the disclosure key.

`questionBySlug`, `questionsByTopic`, and `questionsByPattern` are public,
approved-only reads with limits from 1 to 100. Source-language fields and
attribution remain unchanged. They also return the mandatory policy-disclosure
translation key so question pages cannot omit the recruiter and practice-only
warning. List memberships are metadata, not embedded list content. NeetCode
memberships point to the original problem; NeetCode solution pages, videos, and
problem bodies are rejected.

## Practice workflow (`interview.*`)

All procedures require a non-expired member session. `models` lists permitted
OpenRouter text models from a fixed public metadata endpoint. `create` stores a
key-free session. `prepare` reserves one member message and returns untrusted
context plus a draft. The browser calls OpenRouter directly, then `complete`
accepts a pair of turns or `release` frees the reservation on failure. Use the
same request ID/content for retries; released/expired attempts need a new ID.
`read` returns the owned transcript, context, pending attempt and report for
resume/export. `finish` validates evidence and ends the session. `delete`
erases the transcript and report.

The server never accepts or forwards a provider credential. Input schemas are
strict; every supplied session is owner-scoped. All errors are translated and
withhold raw provider/database exceptions. A rate-limit error carries
`prepkitHint` and `prepkitLimit.{limit,resetsAt}`. Request body
limits, origin checks, secret-shape refusal and no-store responses apply to
interview calls before the tRPC adapter. Interview errors are never logged.
See `docs/prepkit-domain.md` for states and evidence rules.
