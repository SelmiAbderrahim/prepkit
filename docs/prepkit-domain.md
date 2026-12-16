# PrepKit domain contract

This document describes the data, state machines, limits and access rules that
the application implements. Update the section you touch in the same pull
request.

## Experiences

| Actor | Shortest safe journey | Authorization boundary |
| --- | --- | --- |
| Visitor | Search or browse, open a programmatic or detail page, inspect attribution and policy warnings | No account for public reads |
| Member | Save a favorite, track roadmap progress, run BYOK practice, review a key-free report | Authenticated member; every owned row scoped to the session user |
| Submitter | Submit an original resource, keep a private status token, read the decision and reason | No mandatory account; scoped, unguessable status token |
| Operator | Seed and ingest content, review submissions and reports, answer support email | Database and command line; there is no staff page. The audited functions re-read the `moderator` or `admin` role |

Sign-in appears only when the next action requires it. Filters, drafts,
transcripts, and progress survive authentication, refresh, navigation, retry,
and reconnect. Key material stays separate. Each state has one obvious primary
action and an honest recovery path.

## Entities and aggregate boundaries

1. **Taxonomy registries:** categories, topics, roles, languages, difficulty,
   listing types, license classes, and source repositories. Stable slugs and
   aliases are registry-owned.
2. **Members and roles:** better-auth members, sessions and roles.
   Authorization is server-side.
3. **Listings and search documents:** approved resources, category and topic
   associations, searchable projections, facets, rank inputs, and publication
   state.
4. **Companies, AI policies, and salary data:** companies, sourced interview
   processes, dated round-level AI policies with explicit unknown states, and
   approved salary datasets.
5. **Questions:** question references, patterns, difficulty, source evidence,
   original PrepKit content, and assessment eligibility.
6. **Roadmaps, progress, and favorites:** roadmaps and nodes, member progress
   history, and unlimited favorites.
7. **Ingestion runs and attribution:** source snapshots, sync runs, quarantine,
   derived records, provenance, notices, correction, and takedown cases.
8. **Submissions and moderation:** submissions, private status tokens,
   evidence, decisions, reasons, optional badges, and immutable moderation
   events.
9. **Interview sessions and rubric reports:** practice modes, key-free
   sessions and transcripts, asked-question history, rubric evidence,
   `not assessed` results, and deletion/export status. Provider keys are not
   entities and never enter server state.
10. **Newsletter consent:** explicit opt-in, source, locale, proof timestamp,
    preferences, unsubscribe, suppression, and erasure state.
11. **Audit logs:** append-only actor, action, target, reason, prior/new state,
    correlation, and timestamp for consequential operations.

Each aggregate owns its writes. Cross-aggregate projections are rebuilt from
stable identifiers and events; they do not bypass the owning authorization or
state transition.

## Programmatic page families

The five families are:

1. best resources;
2. role roadmaps;
3. topic questions;
4. company interview process and questions;
5. language preparation.

The first tranche is 12 best-resource pages, four role pages, and four topic
pages. Company and language pages wait for complete evidence. AI-editorial
pages reuse these families. Google's duplicate company intents share one
canonical. The research backlog is at most 99 candidate pages, not promised
production coverage. A page is indexable only when its content guard passes.

## Access

Public pages, search, source credits, licence notices and AI-policy warnings
need no account. A signed-in member gets every member feature. There are no
plans, payments or usage tiers; only the rate limits in
`src/server/prepkit/rate-limits.ts` bound use.

### Unused tables

Earlier versions sold access and counted visits. Their tables stay in the schema
only so that existing databases migrate, and no code reads or writes them:
`orders`, `entitlements`, `subscriptions`, `webhook_events`,
`prepkit_subscriptions`, `prepkit_orders`, `prepkit_webhook_events`,
`prepkit_entitlements`, `prepkit_interview_daily_usage`,
`prepkit_analytics_events`, `prepkit_visitor_sessions`, `prepkit_visitor_days`,
`prepkit_newsletter_sponsors`, `prepkit_license_exceptions`,
`prepkit_role_audit_events` and `prepkit_admin_audit_events`. No job deletes their
old rows.

## BYOK practice interviewer

The v1 interviewer is text only, asks one question or follow-up at a time, and
supports four practice modes. It gives evidence-based rubric feedback with
explicit `not assessed` states and remembers roughly the last 40 questions to
avoid repetition. It is practice, not a live interview copilot or hiring
prediction.

A member enters a provider key only when starting the first practice session.
The key lives in browser memory or `sessionStorage` and goes directly from the
browser to the provider over TLS. PrepKit never receives, persists, logs,
traces, or returns it. Page memory is the default. Two member-initiated paths
use `sessionStorage`: the opt-in "Keep my key for this tab" vault
(`prepkit.byok.tab`) and the pending OpenRouter OAuth PKCE record
(`prepkit.byok.pkce`); see "Member practice UI" below. No server proxy fallback is allowed. PrepKit servers may
authorize the workflow, reserve and commit a message, deliver non-secret
context, and retain key-free transcripts and rubric reports. Client completion
callbacks are untrusted. Encrypted-at-rest key storage is non-default v2
documentation only.

## Content licenses and attribution

Every source has one class:

- `EMBED-WITH-ATTRIBUTION` for approved repository-owned paths and fields;
- `SHARE-ALIKE-SECTION` for isolated public share-alike material;
- `LINK-ONLY` for manually reviewed title and canonical URL only;
- `UNVERIFIED-BLOCKED` when rights are missing or unclear.

roadmap.sh and NeetCode.io are permanently link-only. Every derived record
stores `sourceRepo`, full `sourceCommit`, `license`, and UTC `lastSynced` plus
the remaining provenance required by the license ledger. Every derived page
shows attribution. Attribution and licensed content are not paywalled.
Ingestion reads allowed repository content or approved factual APIs and never
scrapes rendered sites.

### Taxonomy and source registries

Categories form a
parent-restricted hierarchy. Topics, roles, programming languages, difficulty
levels, and listing types use stable machine IDs and unique slugs. Display
labels are translation keys in all eight application catalogs. License names,
SPDX identifiers, repository names, and slugs remain untranslated.

The license registry records its notice, attribution template, URL,
share-alike requirement, and whether embedding is allowed. The source registry
records the exact repository or canonical source, branch, license, ingestion
classification, sync cadence, verified commit, and scope notes from the license
ledger. Database triggers reject an embeddable license for `LINK_ONLY` or
`UNVERIFIED_BLOCKED`, require `SHARE_ALIKE_SECTION` for a share-alike license,
and reject the inverse mismatch. roadmap.sh and NeetCode.io remain permanently
link-only. Unknown rights remain blocked.

A page that lists several records prints each distinct license text once
. Cards name their license, author and source and link to
the page's collapsed "Licenses used on this page" section
(`PageLicenses`), which lists every copyright line above the one shared
license text. A detail page still prints its record's notice in full, and
a share-alike notice stays beside the material it covers. Records keep
their own notice; only the rendering is grouped.

All registry slugs use `src/lib/prepkit/slugs.ts`: lowercase ASCII,
hyphen-separated, at most 80 characters, and protected from the reserved route
segments `interview`, `roadmap`, `best`, `api`, and `admin`. Collisions receive
the first available numeric suffix starting at `-2`. A published slug cannot
change until the same transaction records its old and new value in
`prepkit_slug_redirects`.

Run `DATABASE_URL=<disposable-url> pnpm db:seed:prepkit` after migrations. The
seed reads the checked-in taxonomy and licensing fixtures, validates license pairings,
upserts by stable ID, preserves rows absent from the fixture, and records the
combined fixture version. Running it again is a no-op: an upsert only rewrites a
row, or bumps `updated_at` and `applied_at`, when a stored value differs from
the fixture. Add
vocabulary only through the owning fixture, translation parity, migration and
seed review, and paired automated tests. Listing, ingestion and page
code consumes these registries but does not redefine their strings.

Taxonomy fixture `2026-12-11.1`  adds role
`forward-deployed-engineer` and topic `forward-deployed-engineering`, and the
licensing fixture `2026-12-11.1` adds nine `LINK_ONLY` publishers;
`REGISTRY_SEED_VERSION` is `2026-12-11.1+2026-12-11.1`. Details are in
"Forward Deployed Engineering subject area" below.

### Listing type and item kind

Two separate axes label PrepKit records, and `src/lib/prepkit/taxonomy-labels.ts`
is the one label map for both:

- **Listing type** (`prepkit_listings.type`, `LISTING_TYPE_IDS`): the format of
  the listed work: `resource` (a guide or article, labeled that way), `course`,
  `book`, `repo`, `tool`, `community`, `newsletter`, `youtube`, `jobboard` or
  `unknown`. Labels: `prepkit.registries.listingTypes.*`
  (`LISTING_TYPE_LABEL_KEYS`, `listingTypeLabelKey`).
- **Item kind** (`FAVORITE_TARGET_TYPES`): which PrepKit record a favorite,
  report or saved row points at: `listing` (shown as "Resource"), `company`,
  `question` or `roadmap`. Labels: `prepkit.taxonomy.itemKinds.<kind>.one` for
  one item and `.other` for a group such as a filter (`ITEM_KIND_LABEL_KEYS`,
  `itemKindLabelKey`). The member Overview and Saved views use it.

A type comes from source evidence only. Repository parsers set it from the
source file: every Free Programming Books record comes from its
`books/free-programming-books-*.md` lists, so it is a `book`. A record whose
format the source does not state is `unknown`, and an editor may correct it
through the audited listing write.

Difficulty and price follow the same rule. No repository source states a level,
so the importer writes `difficulty = unknown` and the submit form starts at
`unknown`. Price stays `free` only where the source makes it verifiable: the
listed work is the openly licensed repository page itself, or the source is a
list of free resources (Free Programming Books).
`scripts/prepkit-catalog-corrections.ts` (`pnpm catalog:corrections`, a dry run
by default; `--apply` needs `PREPKIT_SEED_ACTOR_ID`) moves rows that still hold
the former importer default `medium` to `unknown`, and sets derived
roadmaps to the role in `DERIVED_ROADMAP_ROLES` (DataBurst's roadmaps are
`data-engineer`). It writes through `writeListing` and `writeRoadmap`, so
provenance, attribution and licensed text stay unchanged and each change has an
audit event. A row with an audit reason outside the known pipeline reasons may
hold an editor's level; it is skipped and listed for review. A second run
changes nothing.

Curated surfaces (the home "Free resources" cards and listing-detail "Related
resources") pass `picks` to `searchListings`. Picks leave out the sources in
`EDITORIAL_PICK_EXCLUDED_SOURCES` (`engineering-playbook`, `open-source-guides`:
licensed and searchable, but not interview preparation), rank current reviewed
editorial first, and rank related items by shared topics. The home picks keep
only `price_model = 'free'`. Search relevance adds fixed boosts
(`RELEVANCE_WEIGHTS`) when every query term is in the title, the phrase is in
the title, the exact phrase appears anywhere, a topic or language matches, and
the editorial is current and reviewed. On a skill query a book loses
`BOOK_PENALTY`, which is larger than all boosts together. Hyphens in a query
read as spaces, and curated synonyms cover system design, rate limiting and
Two Sum spellings.

### Members and roles

Members sign in with an email magic link, or with GitHub or Google when their
credentials are configured.

**Roles.** `prepkit_member_roles` stores exactly `user`, `moderator`, or
`admin` per member; a missing row means `user`. An operator writes it in the
database. No auth API field, request body, or session payload can set it, and
`users.role` is not used. A role opens no page. `moderator` and `admin` may answer
support requests by email, and the editorial and moderation functions that the
seed commands call re-read the `admin` or `moderator` role of their actor.

**Suspension.** `prepkit_member_suspensions` holds one row per suspension; it is
active while `lifted_at` is null and at most one active row exists per member
(partial unique index). An operator adds or lifts a row in the database.
better-auth's `session.create.before` hook refuses new sessions, and
`getServerSession` and the tRPC context treat a suspended member's session as
anonymous (`withoutSuspendedSession`, which fails closed on a read error). A
suspension never deletes data.

**Procedure builders.** `publicProcedure`, `protectedProcedure` and
`featureProcedure` live in `src/server/trpc/init.ts`. Errors carry translated
messages and, when useful, a machine hint in `data.prepkitHint`
(`SIGN_IN_REQUIRED`, `RATE_LIMITED`). See `src/server/trpc/routers/README.md`.

**Rate limits.** `src/server/prepkit/rate-limits.ts` applies the shared
sliding-window helper to magic-link sign-in (5 per IP per 5 minutes, 3 per
hashed email per 15 minutes) and to every member write. The sign-in
limiter wraps the better-auth route. A limited request gets the same 429 body
whether or not the account exists, and better-auth returns the same success
body for both, so neither path enumerates accounts.

## AI-policy publication

Company AI policy is round-level, dated, and sourced. Each statement records
the company, interview stage or round, allowed/prohibited/conditional/unknown
status, evidence URL, evidence type, effective or observed date, last checked
date, and editorial notes. Conflicts remain visible. Missing or stale evidence
publishes as unknown, not as a broad company rule. PrepKit tells candidates to
confirm current instructions with the recruiter or interviewer. The practice
tool is never positioned as permission to use AI during a real interview.

## Invariants

- Use explicit state machines for listing publication, ingestion, moderation,
  submissions, interview sessions, newsletter consent, takedown, and
  other consequential workflows.
- All retried mutations, provider callbacks, syncs, and webhook handling are
  idempotent.
- Money uses integer minor units and ISO currency. No floats.
- Caller-owned data is scoped to the member and supplied IDs are rechecked.
- Attribution, license notices, public licensed material, and policy warnings
  never need an account.
- Provider keys never reach or persist on PrepKit servers.
- No analytics, tracking script or third-party pixel loads on any page.
- Claims remain sourced, dated, and no stronger than the evidence. No fake
  social proof, testimonials, ratings, usage counts, scarcity, or outcomes.
- Unknown licenses are blocked. Unknown company policies are published as
  unknown.
- Canonical hosts derive from `NEXT_PUBLIC_APP_URL`.
- Security invariants:
  - A bearer capability or personal data never travels in a request target.
    `submissions.status` and `growth.manage` answer POST only (405 for GET); member client leaves send every call as POST;
    non-cacheable tRPC responses carry `Cache-Control: no-store`; the proxy
    access log records the path only, and its error log stays at `crit`.
  - Shared Redis rate limits prune, count, add, and expire in one atomic Lua
    script; any number of app instances shares one allowance.
  - Audit events never contain an email address or IP.
  - Production processes keep no sign-in, confirmation, or manage link in an
    in-memory outbox.
  - Outbound verification accepts only global unicast destinations (IPv6
    parsed, `2000::/3` minus reserved and translation prefixes) and finishes
    within one wall-clock deadline across DNS, redirects, headers, and body.
- Language locales remain `en/es/fr/de/ar/ru/zh/ja`; Arabic is RTL. Ingested
  content remains in its source language with localized chrome.

## Glossary

| Term | Meaning |
| --- | --- |
| Accepted member message | A member message accepted into the PrepKit practice workflow; provider errors do not count |
| Attribution | Visible source, author, license, and modification credit attached to derived material |
| BYOK | Bring your own provider key; the browser sends it directly to the provider |
| Derived record | PrepKit data based on an approved external source and carrying immutable provenance |
| Listing | A reviewed interview or job-preparation resource in the directory |
| Member | An authenticated person with owned favorites, progress, and practice state |
| Programmatic family | One of the five locked templates used for evidence-qualified public pages |
| Source language | The language of ingested material, retained while interface chrome is localized |
| Submitter token | A private, scoped token used to check a submission without mandatory registration |
| Unknown | An explicit evidence state, not permission to infer or fill a gap |

## Listing directory and search

`prepkit_listings` owns stable slugs, original titles/descriptions, outbound URLs,
registry type/difficulty (including explicit `unknown`), free/freemium/paid/unknown
price models, a nullable publisher separate from the attribution party, optional integer minor
units with ISO currency, featured/sponsored flags and disclosure, submitter,
status, upvotes, source/commit/license/sync provenance, attribution, version, and
UTC timestamps. Null price means unknown; it never means zero. Slugs follow the
shared normalizer and cannot change after creation. Duplicate slugs return a
conflict for an editor to resolve. No body, lesson, question, or solution field
exists. Sponsorship fields carry disclosures; this does not activate sponsorship
sales. Upvotes are ranking inputs; the member voting endpoint is
described in "Detail pages and member interactions".

Categories join the category registry. `listingTags` references the topic
registry, the controlled tag vocabulary. Separate role and programming-language
joins support those facets; language means the resource's programming language,
not the interface locale. Composite primary keys prevent duplicate joins, and
reverse indexes support category/tag/role/language lookups.

All listings reference a reviewed source and its exact license. Blocked sources
cannot enter this aggregate. Link-only sources permit a manual title, URL and
at most 500 characters of **original editorial description**, and no
source description or body is ingested. Known roadmap.sh,
NeetCode.io and developer-roadmap URLs receive the same restriction even if an
editor supplies a different source ID. The restricted Neetcode-150 source cannot
supply a derived description. These rules apply in the write service and database;
reverse registry guards prevent a subsequent rights change from silently making
existing listings invalid. A rights change requires an owning takedown/migration
workflow, not an override of these guards.

Derived records require a full 40-character source commit, sync time, content and
license snapshot SHA-256 hashes, source URL, attribution party, notice,
acquisition method, and modification note. Share-alike derivations require
`attribution.section = "share-alike"`. Attribution is a bounded, strict object;
unknown fields are rejected. Publication still requires editorial review of
path-specific rights and whether a description is original. A database cannot
establish authorship from text alone. Public responses always include the license
and complete attribution, never submitter identity or audit information.

Listings start `pending`. Legal changes are pending to approved/rejected/retired,
approved to retired, rejected to pending/retired, and retired to pending.
Same-state edits are permitted. Only approved records appear in public APIs.
The service locks and rechecks the actor's PrepKit admin role and supplied target,
preserves the submitter, validates the expected version, and writes the listing,
joins, and immutable audit event in one transaction. Listings are a global
editorial aggregate, not a member-owned draft store; an authorized admin may edit
another submitter's listing. Ordinary members and moderators cannot mutate it.

Create/update/retire accept a reason and an actor-scoped idempotency key.
Concurrent identical retries return the original ID/version/status; reuse with
different input conflicts. The audit retains actor, target, prior/new status,
reason, request digest, version, and timestamp without content snapshots. Audit
rows have no user FK and reject update, delete, and truncate. Role rechecks and
optimistic versions prevent stale privileges and lost updates. Mutations have
independent limits of 60 per IP and 30 per member per minute.

Search is PostgreSQL only. A stored generated `tsvector` uses `simple` tokenization
and weights title A, category/topic slug words B, description C. Join and taxonomy
slug triggers maintain its bounded projection, and direct attempts to write
arbitrary projection text are overwritten. A GIN index supports FTS; a second GIN
index on lowercased titles uses `pg_trgm` for word-similarity matching. Migration
0010 enables the extension idempotently in the public schema. Query terms use
safe alphanumeric lexemes joined with AND prefix operators; punctuation-only
queries return no matches. Descriptions stay in the source language.

Results sort descending by rounded text rank plus a 0.01-weighted title word
similarity, featured, upvotes, created time, and UUID. The final UUID breaks ties.
Filters are AND-combined single values for type, category, topic, role,
difficulty, price, and programming language. Facets return sorted
`{ facet, value, count }` rows over **all filtered matches before pagination**;
they are conjunctive, not self-excluding counts. `total` counts unique listings.
Limits default to 20, max 100 for SEO index consumers; related results default to
6, max 20, share any category, and exclude the anchor listing.

Cursors are base64url JSON containing `v:1`, database revision, filter digest,
score, featured, upvotes, UTC createdAt, and UUID. They contain only public data,
are strictly validated, and use tuple keyset pagination. Changing filters or
page size requires a new cursor. Any directory write makes old cursors conflict;
clients restart the search while preserving filters. This deliberately avoids
silently skipping or duplicating records when ranks or publication change.

Redis keys are `cache:prepkit:listings:search:v1:<hash>` (now `v4`, see
"Search extensions ") and
`cache:prepkit:listings:detail:v1:<hash>`, with 60-second TTL. The hash includes
the database revision and complete query/slug (raw search text is not in keys or
logs). Category/type index and related reads reuse the search cache. Every listing
write and relevant join change increments a singleton revision transactionally.
Reads use a repeatable-read snapshot for revision, rows, facets and totals. Thus
an old in-flight loader can only fill an obsolete key, and Redis failure cannot
undo invalidation. Old keys expire without scanning Redis; cache read/write errors
fall back to PostgreSQL. Registry taxonomy edits refresh listing projections and
invalidate the same namespace.

### Query parameters, redirects and report details

Amends the page-link rule below: user-facing page links no longer carry
`revision` (`rev=`). Numbered pages are served from the current revision;
the API still returns `revision`, and a keyset cursor (`v:1`/`v:2`) still
detects a stale ordering, so only cursor URLs restart on a revision change.

- **One schema per route.** `src/lib/prepkit/route-params.ts`
  (`ROUTE_PARAM_RULES`) parses the query of `/search` (and `/categories/*`,
  `/types/*`), `/questions`, AI policies, AI rounds, member saved and
  practice history with zod. Each
  parameter is checked alone; repeated values, empty values and values over
  their length are invalid.
- **Invalid → 308.** The middleware answers a syntactically invalid value, or
  the retired `rev`, with a permanent redirect to the same URL without that
  parameter (other parameters and their order kept).
- **Out of range → 307.** A valid `page` past the last page of the current
  result (or past `SEARCH_MAX_PAGE`) is answered by the page itself with a
  temporary redirect to the last page, because the count is only known after
  the query. The search segment therefore has no segment `loading.tsx` (a
  redirect after streaming starts would be a client redirect).
- **`more=<facet>`.** Expands one facet group in the server-rendered rail; the
  rail otherwise shows the top five options plus every selected one, and the
  "more" control is a plain link, so every facet is reachable without
  JavaScript.
- **Unavailable sorts.** When no result in the set has a difficulty, the
  difficulty sorts are offered disabled with a reason; a URL that requests
  one keeps relevance order and says so.
- **Report details.** `submissions.report` (`itemReportInput`) accepts empty
  `details` for `broken_link` only; every other reason needs 1 to 1,000
  characters. The rule (`reportDetailsRequired`) is shared by the form, the
  zod input and the database check `prepkit_item_reports_text_check`
  (migration `0042_prepkit_report_details_optional`).
- **Policy freshness badge.** A "may be out of date" badge shows wherever a
  policy's last-checked date is rendered, past the register's review window
  (90 days, 30 for monthly lists); it never changes the stored policy or an
  `unknown` state.

### Search extensions

The contract above stays valid for existing callers; these additions
extend it (`src/lib/prepkit/listings.ts`, `src/server/prepkit/listing-search.ts`).

- **Facet values.** Every listing facet (`type`, `category`, `topic`, `role`,
  `difficulty`, `price`, `language`, `company`) accepts one value (scalar
  input and single-value URLs) or a list of at most 10. Values are
  deduplicated and sorted. Values in one facet are ORed; facets are ANDed.
- **Sorts.** `relevance` (default, unchanged order), `newest`, `checked`
  (unchanged), and `difficulty_asc` (easy, medium, hard, unknown),
  `difficulty_desc` (hard, medium, easy, unknown), `free_first` (free,
  freemium, paid, unknown). Unknown difficulty and unknown price are last in
  both directions. The ranked sorts break ties by relevance score, then newest
  `created_at`, then UUID. Sponsorship never changes rank; the existing
  featured placement only applies to `relevance`.
- **Pages.** `page` (1 to 100) gives random access with `limit` rows from the
  same repeatable-read snapshot as the total, and returns `page`, `pageCount`,
  `pageSize` and `revision`. Page links carry that `revision`; a different
  current revision answers `CONFLICT` (stale), and the page restarts at page 1
  with its filters and sort. A page past the end returns no rows with the
  real `pageCount`. `page` and `cursor` together are `BAD_REQUEST`.
  Keyset `v:1` cursors still serve `relevance`, `newest` and `checked`; the
  ranked sorts emit `v:2` cursors (`revision`, filter digest, bounded offset).
  A cursor from another sort or filter is rejected. Every listing write bumps
  the revision, so one revision is one immutable ordering: pages and offsets
  can neither skip nor repeat a row.
- **Facet counts.** `facets` keeps its conjunctive meaning. `facetCounts` is
  new: each facet with a selection is counted with every other facet applied
  but not itself, so more values in that facet stay discoverable; facets
  without a selection equal `facets`.
- **Relevance.** `src/lib/prepkit/search-synonyms.ts` holds curated synonyms
  (`dp`, `ds&a`, arrays, trees, graphs, binary search, heaps, python) with
  spellings in the eight locales, matched as whole phrases. A synonym adds an
  OR group of English terms (the catalog's source language), and on a bare
  skill query also matches records tagged with its topics or language
  (+0.2 each to the score). The text rank is normalized into [0, 1). On a
  recognized skill query without book words, books lose a fixed 1.0 (they
  stay in the results, after matching practice material); a book-word query
  gives books +0.3. Title trigram similarity remains the typo fallback.
  `suggestSearchQuery` offers one close curated spelling for an unknown query
  that found nothing; the entered query is kept unless the visitor follows it.
  Results expose the matched synonym ids, never the query text.
- **Cache.** Namespace `prepkit:listings:search:v4`; the key hashes the
  revision and the normalized input (facet lists, sort, page, cursor).

### Member roadmap additions

`prepkit_member_roadmap_listings (user_id, roadmap_id, listing_id,
created_at)`, primary key on the three ids (migration 0031), belongs to the
roadmaps/progress aggregate. It holds a member's own extra resources for a
roadmap. It is separate from the ordered editorial nodes: it never changes
the curated tree, node resources or node progress, and it is not
a completed step. Writes (`roadmaps.setMemberListing`,
protected) take the member's `roadmap-progress` advisory lock, carry an
explicit desired state (retries are idempotent; concurrent adds store one
row), add only an approved listing to an approved roadmap that is not from a
permanently link-only source, and stop at 100 additions per roadmap
(`CONFLICT`). Removing always works, including for a retired listing or
roadmap. Reads (`roadmaps.memberListings`) are scoped to the session member.
Rows are part of the account export (`roadmapAdditions`) and are deleted
with the account (foreign-key cascade). The listing page offers "Add to a
roadmap"; guests are asked to sign in and return. The roadmap checklist
shows "Your added resources" to their owner only.

"Practice this topic" on a listing uses the first listing topic that the
question-mode registry maps to a mode: an approved question on that topic
opens directly (`?mode=…&question=…`, validated again server-side), otherwise
the practice picker opens in that mode. Signed-out visitors keep the intent
through sign-in.

The roadmap entity kind (`kind=roadmap`) has no listing facets or sorts:
unsupported choices are named and removable, never silently applied.

### Roadmap entity kind

A roadmap is a directory **entity kind**, not a listing type. `LISTING_TYPE_IDS`,
the listing search input and output, and existing `/search` URLs are unchanged.
The kind contract is `src/lib/prepkit/directory-search.ts`: `DIRECTORY_KINDS`
(`listing`, `roadmap`), `parseDirectoryKind` (absent or unknown means listing),
the `RoadmapHit` row, and the `DirectoryHit` union with the `roadmapDirectoryHit`
adapter for later mixed result lists.

`searchRoadmaps` (`src/server/prepkit/roadmaps.ts`), exposed as the public,
session-independent `roadmaps.search` (in `PUBLIC_DIRECTORY_READS`), reads only
approved roadmaps. It drops the words that name the kind (`roadmap`, `roadmaps`
and their ja/zh forms), keeps at most 8 terms of 80 characters, and requires every
remaining term to occur (ILIKE, metacharacters escaped) in the title, description,
role or topic. An empty query lists every approved roadmap. Input is
`{ query ≤160, roleId?, topicId?, limit 1..100 (default 100) }`; output is
`{ items, total }` with each item's node count. Results order by title and id.
Redis keys are `cache:prepkit:roadmaps:search:v1:<hash>` (60 s TTL). The hash
includes a roadmap revision (md5 of id, status, version and updated time) read in
the same repeatable-read snapshot as the rows.

The search page selects the kind with `?kind=roadmap`. Role and topic map to
roadmap columns. Every other listing facet in the URL is named in a visible note
as not applied to roadmaps, with a link that removes it; listing facet rails and
cursors are not shown for the roadmap kind. A listing search with text also asks
`roadmaps.search` for up to three matches and shows them above the listing results
with a link to the roadmap kind, so searching "roadmap" reveals roadmaps. A failed
roadmap read leaves listing output untouched. `robots.ts` disallows `?*kind=` like
the other facets; `/search` stays `noindex, follow`.

Why `/search` is `noindex, follow`: every
query and facet combination is a distinct URL with thin, overlapping result
lists, so indexing them would create near-duplicate pages. The crawlable,
canonical entry points for the same material are the programmatic directory
pages (topics, roles, companies, languages, best resources), the category
pages and the listing pages, all in the sitemap. `follow` lets crawlers reach
those listing pages from search results.

`/search` has one subject parameter, `topic=`. A topic value
matches a listing's tags or its categories, and its facet count is distinct
listings. The retired `category=` name answers one 301 from the middleware
(`retiredSearchParamTarget`) with its values merged into `topic=`. The
server-side `category` facet remains for the category pages and
`listings.byCategory`.

## Resource submissions and moderation

`prepkit_submissions` stores either the signed-in submitter ID or a normalized
guest email, a private status-token hash, the proposed listing payload, its
normalized HTTPS URL, locale, listing kind, badge state and schedule, review
notes and decision evidence, the resulting listing ID, and UTC timestamps.
Guest rows begin as `draft`; only possession of the one-time code sent to that
email can move them to `pending`. A signed-in member must have a verified email
and moves through `draft` to `pending` in the creation transaction. Raw status
and verification tokens are never stored. Commercial submissions receive a
stable, opaque `commercialReference`; no
payment claim exists in this aggregate.

An unconfirmed guest draft holds its URL only while its code can still be used
(30 minutes). After that it can never be confirmed, so it no longer counts as a
duplicate and a new submission of the same URL is accepted. When the same
guest email sends the same URL again inside that window, the existing draft is
updated and a fresh code and status token are issued (`verification_reissued`
moderation event); a different email is still refused as a duplicate. A draft
is confirmed, never resubmitted: `submissions.resubmit` rejects it as an
invalid transition. The private status page accepts the code for a draft, and
every resubmission asks for the original-content attestation again.

The submission state machine is `draft -> pending`, then `pending -> approved`,
`rejected`, or `needs_changes`. A submitter may update a `needs_changes` row and
move it back to `pending`. Rejected and approved submissions are terminal.
Rejection and change requests require a review note. Every transition, badge
check, and decision appends `prepkit_moderation_events`; database triggers reject
updates, deletes, and truncation of that evidence.

URLs must be HTTPS without credentials. Normalization lowercases the host,
removes the default port, fragment, trailing slash, repeated path slashes, and
known tracking parameters, then sorts the remaining query parameters. Creation
locks that normalized value and compares it with every existing listing and
active submission. A repeat returns the existing listing or submission target
instead of inserting another row. DNS resolution rejects loopback, private,
link-local, test, multicast, and reserved addresses before a submission is
accepted.

Creation uses the shared bot-defense hook and independent sliding-window limits:
10 requests per IP per hour and 5 per signed-in member or hashed guest email per
day. Raw email addresses never enter Redis keys. A configured bot provider fails a bad or
missing challenge; when bot defense is not configured, the existing helper's
documented disabled behavior applies.

There is no moderation page. `moderationQueue` and `decideSubmission` in
`src/server/prepkit/submissions.ts` read the queue and record a decision for an
actor whose database role is `moderator` or `admin`; an operator calls them from a
script.

Approval of a `free_with_badge` submission does not require a badge. Badge checks
start only after approval, when the submitter asks for one from the private
status page (see "Growth surfaces" below). The worker resolves and pins a public address for each request, allows
at most three redirects, times out after five seconds, and reads at most 1 MB of
HTML. Each redirect is resolved and screened again. A valid anchor has the
`data-prepkit-badge` marker, points to the host from `NEXT_PUBLIC_APP_URL`, and
does not contain `nofollow` in `rel`. Passing badges are checked again after
seven days; missing or failed checks retry after 24 hours. If a badge on an
approved free listing disappears, the submission is flagged for
review and the listing remains published. A scheduled worker scans due rows in
bounded batches.

Paid and sponsored submissions do not require a badge. Both require disclosure
text and create a listing with the sponsored/disclosure fields set. Approval
locks the submission, rechecks the moderator or admin role, and calls the prompt
13 listing service inside the same transaction. The listing is created pending,
approved with two immutable listing audit events, and linked back to the
submission before commit. Actor-scoped decision keys make identical retries a
no-op and reject reuse with different input.

The Resend pipeline sends localized messages after commit for approval,
rejection, and requested changes. Guest drafts also receive the one-time email
verification code. Messages include the resource title and review note when
applicable, but never the moderator's identity. Delivery failure does not roll
back a recorded moderation decision.

## Companies, questions, and AI policy

`prepkit_companies` owns a stable company slug, name, optional logo URL plus
license note, ordered interview rounds, salary entries, and the current
AI-interview policy. Each round records name, format, duration when known,
round-specific AI permission, and notes. Salary amounts are integer minor units
with ISO currency and carry their own source URL and date.

Policy values are `yes`, `some_rounds`, `no`, or `unknown`. Every policy stores
its source URL and publication date, review date, reviewer for admin changes,
evidence status, and bounded stale window. `verified` means reviewed primary
evidence; `secondhand` means corroborating but non-primary evidence;
`unverified` means the available source does not establish the rule. Unverified
evidence can never publish `yes`.

The two policy dates mean different things and are never shown as one bare
date. `sourcePublishedAt` (`source_published_at`) is when
the employer's source was published or last updated: the UI calls it "Source
dated {date}", or "The source has no date" when it is missing (the homepage
checker also treats a register date that was only an access date as
missing, via `policyPublicationDate`).
`verifiedAt` (`verified_at`) is when PrepKit last checked that source, shown
as "Last checked {date}"; staleness counts from this date. Every surface (the
homepage checker, company pages, the AI-policy index and `AiPolicyNotice`) labels each date and formats it with `Intl` in
the reader's locale (`prepkit.ui.aiPolicy.sourceDate` / `lastChecked`).

Public company reads return approved rows and always add
`policyDisclosureKey = prepkit.companies.policy.confirmWithRecruiter` beside
`allowsAI`. They compute `policyStale` when `verifiedAt + policyStaleDays` has
elapsed. Stale evidence is a warning, never permission. The seed preserves every
register evidence URL, date, status, and content hash in `policyEvidence` and
represents conflicts as round-level entries with a conservative aggregate. Run
`DATABASE_URL=<disposable-url> pnpm db:seed:prepkit-policies` after registries.

`prepkit_questions` stores stable slug/title, an optional licensed problem body,
topic, question pattern, difficulty, canonical external URL, source, license,
repository/commit/sync evidence, attribution, and publication state. Blind 75,
Grind 75, and NeetCode 150 are membership flags only; they do not import
ordering, solutions, videos, or other expressive content. The rights trigger
rejects blocked sources, source/license mismatches, and a body for a link-only
source. NeetCode membership rows must link to the original problem; the schema
and database trigger reject NeetCode problem/solution URLs and stored bodies.
`prepkit_company_questions` connects questions to companies and requires a
1–500 character direct answer for the page lead.

Company search weights name A, process terms B, and policy notes C. Question
search weights title A, topic/pattern/difficulty/list metadata B, and a permitted
problem body C. Both use stored `simple` tsvectors with GIN indexes and
lowercased-name/title `pg_trgm` GIN indexes. Topic and pattern indexes return up
to 100 approved records for programmatic pages.

Editorial writes (`writeEditorial`) re-read the actor's `admin` role and the
supplied target under locks. Expected versions prevent lost updates; actor-scoped request
hashes make retries idempotent. Policy writes record
the verifying actor and date. Every accepted company, policy, salary, or question
change appends an immutable `prepkit_editorial_audit_events` row.

### Question index and practice handoff

`/[locale]/questions` (`(directory)/questions/page.tsx`) is a server-rendered
index of **approved** questions, read through the public
`companyQuestions.questionCatalog` and `companyQuestions.questionFacets`
procedures (`questionCatalog` and `questionCatalogFacets` in
`src/server/prepkit/company-questions.ts`). Both are session-independent
shared-cache directory reads. Filters are URL parameters validated by
`questionIndexFilters` (`src/lib/prepkit/question-modes.ts`): `mode` (one of the
four interview modes), `company` (slug), `difficulty` (registry id) and `topic`
(taxonomy id), plus `page` (1 to 100, 24 per page, title then id order). A
repeated, malformed or unknown value is dropped, the page says so without
echoing it, and server input with an unknown key fails `BAD_REQUEST`. A
company filter that has no approved evidence row is also dropped. Only the
unfiltered first page of a non-empty catalog is indexable and listed in the
sitemap (`/questions`, `pages` family). Filtered or paged views are
`noindex, follow` with the `/questions` canonical, and robots disallows
`mode=` and `page=` beside the existing facet parameters. Question detail
pages stay `noindex, follow`, so the index publishes breadcrumb JSON-LD only.

**Question to mode.** Questions have no mode column. `QUESTION_MODE_BY_TOPIC`
maps every taxonomy topic (typed over `TOPIC_IDS` and tested against
`src/lib/prepkit/fixtures/taxonomy.json`) to a mode or to `null`:
technical = DSA topics, `sql`, `concurrency`, `object-oriented-design`;
behavioral = `behavioral`; system_design = `system-design`, `databases`,
`networking`; genai = `ai-system-design`, `rag`, `llm`, `agentic-systems`.
`ai-coding`, `ai-mock-interviewer-for-software-engineers`,
`ai-assisted-coding`, `code-comprehension-round`, `company-ai-use-policies`
and `practice-without-cheating` are explicitly unmapped: they never match a
mode filter and "Practice this" falls back to the picker. A new topic fails
the test until an editor classifies it. Company association comes only from
`prepkit_company_questions` rows whose company is approved; nothing is
inferred from titles or sources.

**Cards.** Title (link to the detail page, source language), topic,
difficulty and mode chips, evidence companies, the compact attribution footer
with source and license, the share-alike notice when required, Save
(`FavoriteToggle`, target `question`) and **Practice this**. The index shows
only licensed or link-only question references, which are public. The
PrepKit-written practice questions and their flashcards  are free
for everyone; no procedure reads `questionBanks`.

**Practice handoff.** "Practice this" (cards, Random, and the question detail
page, which keeps a separate external "open original" link) goes to
`/member/interviews?mode=<mode>&question=<slug>`; the mode is present only for
a mapped question. A visitor keeps that path through sign-in as the practice
intent. The practice page validates the slug with
`companyQuestions.practiceQuestion` and preselects only an approved, mapped
question (`{ id, slug, title, mode }`); an unknown, retired, pending or
malformed slug shows "unavailable", an unmapped topic shows "unmapped", and
both fall back to the picker without naming the requested content.

**Repeat avoidance (decision).** Random question uses catalog-question
history, not title fingerprints. Migration
`0027_prepkit_practice_question` adds a nullable
`prepkit_interview_sessions.question_id` (FK to `prepkit_questions`,
`ON DELETE SET NULL`). `interview.create` accepts an optional `questionId`
and, inside the existing member lock, rejects it unless the question is
approved and its registry mode equals the session mode. The browser sends it
only while the member keeps the question's mode. `companyQuestions.randomQuestion`
(public, never shared-cached) re-validates the filters and, for a signed-in,
unexpired session, excludes `recentPracticeQuestionIds`: the `question_id`s of
the member's newest 40 (`ANTI_REPEAT_WINDOW`) sessions that named one. The
interviewer's own assistant-turn fingerprint window is unchanged. The result
is a question, `exhausted` (matches exist but all were practiced in that
window), or `empty`; the UI states each honestly. Deleting a session removes
it from the window, as for the fingerprint window. Visitors get no exclusion.

## Roadmaps, progress, and favorites

`prepkit_roadmaps` stores a stable slug, source-language title and description,
role, optional topic, origin, provenance, attribution, and moderation status.
Original PrepKit roadmaps have no external source fields. Derived roadmaps require
an embeddable source registry entry, its matching license, a full commit, sync time,
and the complete attribution payload. Derived evidence uses a Git or GitHub API
acquisition method, SHA-256 content and license-snapshot hashes, and a nonempty
modification note. The database rejects link-only and blocked sources. This
permanently excludes roadmap.sh and `developer-roadmap` content from roadmap bodies
and structure. A node may still contain a reviewed external link to roadmap.sh with
a manual title and attribution whose source URL matches the link.

`prepkit_roadmap_nodes` is one ordered tree per roadmap. Every nonempty roadmap has
exactly one root. A parent belongs to the same roadmap, sibling positions are unique,
and deferred database checks reject cycles and disconnected nodes. Approved roadmaps
cannot be empty. Node resources are ordered links to approved listings, approved
questions, or an external link. Public `roadmaps.bySlug` returns the complete nested
tree and the resource's public attribution. `roadmaps.index` returns at most 100
approved rows for role and topic programmatic pages.

`prepkit_roadmap_progress` has one row per member and roadmap. It stores a unique
array of node IDs, an optimistic version, and the last update time. Every node in the
array must belong to that roadmap. There is no limit on tracked steps. The server
never accepts a user ID from input.

`prepkit_favorites` uses `(userId, targetType, targetId)` as its primary key. The four
target types are listing, company, question, and roadmap. A database trigger checks
that the polymorphic target exists. Dashboard reads use a newest-first keyset cursor.
Favorites are unlimited.

Guest state uses the browser key `prepkit:guest-state` and schema version `1`:

```json
{
  "version": 1,
  "favorites": [{ "targetType": "roadmap", "targetId": "uuid" }],
  "progress": [{ "roadmapId": "uuid", "completedNodeIds": ["uuid"] }]
}
```

The UI owns storage and calls `roadmaps.mergeGuestState` once after sign-in with an
idempotency request ID. The server validates every target, unions favorites and node
IDs, and never removes account state. Version 1 accepts duplicate entries and
normalizes them to sets. A missing version is treated as version 0 by the future UI;
its migration adds `version: 1` and empty missing arrays. Unknown future versions must
remain in local storage and must not be sent until the UI understands them.

`prepkit_member_retention_audit_events` records `guest_merge` and
`flashcard_merge` events; `limit_hit` rows come from earlier versions.
It contains counts, request hashes, and request IDs, but no content or provider keys.
The table is append-only. Replaying a merge request returns its recorded result;
reusing the request ID with a different payload conflicts.

### Roadmap index and roadmap URLs

`/[locale]/roadmaps` is a server-rendered index of approved roadmaps
(`readRoadmapIndex`, `src/server/prepkit/roadmap-pages.ts`, built on
`roadmapIndex`, which now also returns node and visible-resource counts). Each
card shows title, description, role and topic, step count, origin, license, the
share-alike notice when it applies, the attribution of a derived roadmap, and a
Save toggle (favorite target `roadmap`). The `(directory)` group has no
`loading.tsx`, so metadata stays in the document head; empty and error states are
server-rendered panels.

URL rule: a roadmap that a qualified role directory page embeds
(`editorial.roadmapSlug`) is reached through that page. Every other approved
roadmap is reached at `/roadmaps/<roadmap slug>` on the **existing** role route:
when no qualified role page has the slug, `DirectoryPage` renders its `fallback`
(`RoadmapFallback`, `src/components/prepkit/roadmap-detail.tsx`) instead of a 404.
The fallback shows the tree with the account-persisted checklist, Save, key facts,
notices and attribution. A roadmap that a role page embeds redirects there
permanently. `guardDirectoryRequest` and `/api/prepkit/seo-status` accept the
fallback through `readRoadmapFallback` (approved only, never a permanently
link-only source, cached under the directory revision). Role pages and roadmaps
share the namespace: a role page whose slug equals a different roadmap's slug
owns the URL, and that roadmap is omitted from the index. Saved and progress
links keep `/roadmaps/<roadmap slug>`, which this rule always resolves.

Thin-page policy mirrors the role family: a fallback page is indexable only with
at least 8 nodes and 5 visible resources; otherwise it is `noindex, follow`.
Discovery adds `/roadmaps` (family `pages`) only when at least one roadmap has a
URL, and indexable fallback pages under family `roadmaps`. An empty or unreadable
index is `noindex`. Metadata uses `prepkitMetadata` (canonical from
`siteConfig.url`, locale alternates); JSON-LD is a breadcrumb plus an item list on
the index and a breadcrumb plus `guideJsonLd` on a fallback page.

### Roadmap step anchors and display title

The guided timeline (`roadmap-timeline.ts`) numbers the leaf steps of the single
step model (`roadmap-steps.ts`; the root is never a step) continuously in page
order. A node with children is an unnumbered group heading with its step count.
Each step row carries the anchor `step-<n>-<slug>`, where `<slug>` is the
lowercase ASCII slug of the source-language title (accents folded, at most
48 characters, cut at a word boundary, empty for a title without Latin letters or digits, giving
`step-<n>`). The header button keeps the old id `roadmap-node-<node uuid>`, so
saved and shared links still land on the step. `resolveStepHash` accepts the
new anchor, the legacy id and `step-<n>` with a stale or missing slug, and opens the step on load
and on `hashchange`. Anchors are presentation only: progress and
`setNodeComplete` still use node UUIDs.

Directory page copy gains an optional per-locale `displayTitle` (at most 120
characters, reviewed, never produced by truncating in code). When present it
is the H1; `<title>`, metadata, JSON-LD and the breadcrumb keep `title`. A
missing value means the H1 is the full title. No schema change: the field
lives in the validated editorial JSON. The backend role page has it in all 8
locales in `data/prepkit-seed/directory-pages.json`; production needs a
`directory-pages-dry-run` and `directory-pages-import` to show it.

At render time a role page merges its editorial sections and generated
reading paragraphs into one "About this roadmap" region: sections whose
headings match after case and spacing folding render once under the first
spelling, an identical paragraph renders once, and order is first
appearance. A step of an original roadmap hides its description when it
repeats the learning outcome (equal, one contains the other, or a content-word
Jaccard of at least 0.7); derived source text is always shown. Stored text is
never edited; both rules are tested in `roadmap-timeline.test.ts`.

Stored progress. Progress rows of retired or unpublished roadmaps stay stored,
exported and readable (account progress shows them as no longer listed), and
their steps cannot be changed through `setNodeComplete` (`NOT_FOUND`). An editor
tree edit that deletes a node strips it from progress; a rebuild outside the
editor (an ingestion sync) can leave the ID behind, which then counts nowhere and
is dropped on that row's next write. `setNodeComplete` and `mergeGuestState` both
hold the per-member `roadmap-progress` advisory lock.

Steps. Only a node with a parent and no children is a
trackable **step**. The root is the roadmap's introduction and a node with
children is a section heading: neither renders a checkbox, and neither counts
toward progress totals. The roadmap header,
progress denominator, card and stat counts, section counters, "Continue" and
the account progress summary all derive from that one rule
(`src/lib/prepkit/roadmap-steps.ts`; `stepNodeSql` in
`src/server/prepkit/roadmaps.ts`). `setNodeComplete` refuses to tick a
non-step node (`NOT_FOUND`) but still lets one be cleared, and
`mergeGuestState` drops non-step ids instead of rejecting the merge.
Progress written before this rule that lists an introduction or section id
keeps the id in storage (it is exported and never silently rewritten) and
ignores it everywhere it would count. `nodeCount` (all nodes) still feeds
the existing publication thresholds; `stepCount` is what readers see.

Practice links. A roadmap's "Practice interview" link is
`/member/interviews?track=<technical|behavioral|system-design|genai-system-design>&role=<registry role id>`,
built by `roadmapPracticePath` in `src/lib/prepkit/roadmap-practice.ts` from
the `roleId` and `topicId` each definition (and ingested roadmap) already
stores: a topic with an interviewer mode (`QUESTION_MODE_BY_TOPIC`) wins,
otherwise the role's default (`ROLE_PRACTICE_MODE`, behavioral for
engineering managers, technical otherwise). The practice page parses
`track`, the older `mode`, and `role` with zod; an unknown value, or an older
`?role=<roadmap title>` link, falls back to the default picker. The role id
is shown as its localized registry label. No title or secret enters the URL.

Step practice questions. `prepkit_roadmap_node_practice`
links a step (a non-root leaf) to up to three approved PrepKit original
questions in reviewed order. Rows come only from the reviewed side file
`data/prepkit-seed/roadmap-practice.json` through `pnpm seed:prepkit
roadmap-practice`, which refuses unknown or unapproved questions, non-step
nodes and roadmaps that are not PrepKit-written, replaces a changed
roadmap's rows in one transaction, touches `prepkit_roadmaps.updated_at` so
the directory revision changes, and writes a `roadmap_practice` audit event
(never `roadmap`, which the definition seed reads as an editor edit). A
retired question drops out of the public read; deleting a question with
links is refused; deleting a node cascades. Readers: `roadmapBySlug`
(`practice` per node) and `practiceQuestionSteps` (question page back links).

Reading list. A roadmap's node links are its reading list.
On a role page, a curated listing that a node links renders under that node
with the page's "why listed" (`withResourceReasons`); the page's separate
list keeps only curated listings no node links. "How the reading list
follows the steps" and "Gaps and limits" are generated from
`roadmapReadingFacts` (`src/lib/prepkit/roadmap-reading.ts`), never written
by hand, so they cannot contradict the links.

### Reviewed roadmap seed

Reviewed definitions live in `data/prepkit-seed/roadmap-definitions.json`
(format 2, see below) and are validated by `roadmapSeedFile` in
`src/lib/prepkit/roadmap-seed.ts`: registry role and topic ids, unique
non-reserved slugs, one root, parents in the same roadmap, unique sibling
positions, no cycles, no duplicate targets, at most 300 nodes and 30 targets per
node. Targets are `{ kind: listing | question, slug }`, resolved only at apply
time against approved rows and never invented. Unresolved targets are skipped and
reported; a leaf without a resolved target is dropped and a heading survives only
through a descendant. `selection.mode` decides create or skip: `minimum-nodes`
for original curricula, `all-targets` for a derived collection.

`pnpm seed:prepkit roadmap-seed` (or `roadmap-seed-dry-run`) runs with an admin
`PREPKIT_SEED_ACTOR_ID`, in one transaction under an advisory lock, and writes a
JSON report of `created`, `exists` or `skipped` per roadmap. An existing slug in
any status is never modified, so reruns are no-ops. Originals are created through
`writeRoadmap` as approved with idempotency key `roadmap-seed:v1:<slug>`. The
derived "Grind 75 questions by topic" roadmap regroups the 75 questions of the
pinned Tech Interview Handbook file (`e1d28e8…`, MIT, Yangshun Tay) by topic in a
PrepKit-chosen order; it does not copy the weekly schedule, durations or order,
and stores no LeetCode text. Apply re-verifies the recording, license hash and
exact 75-slug collection, inserts full provenance and attribution, and creates the
roadmap only when every target is approved, so a partial set is never labelled
Grind 75. Seeded derived roadmaps have no ingestion derived record;
`derivedRecordsForCommit` returns them by repository and commit for takedown, and
the license-exception scan reads them from `prepkit_roadmaps`. Production seeding
needs separate authorization.

A new install loads everything with `pnpm db:bootstrap`
(`scripts/db-bootstrap.mjs`), which runs the migrations and each seed command in
order. It judges the recorded link evidence on the day of the last review
(`catalog-import --now=`), so a later clone can load the reviewed snapshot.
`question-approve-slugs` then approves the reference questions listed in
`data/prepkit-seed/question-approved-slugs.json`, the ones that the public
directory publishes. It refuses a row whose content hash is not the reviewed one.
Without `PREPKIT_SEED_ACTOR_ID` the writer is a local seed account that holds the
admin role only during the run.

Grind 75 question approval. The catalog import
publishes a question only with healthy HEAD evidence, and leetcode.com answers
that check with HTTP 403, so the 75 manifest entries stay `pending` with their
recorded evidence. The maintainer's decision is recorded in
`data/prepkit-seed/question-approvals.json` (decision `grind-75-2026-10-02`, the
75 source keys with content hash, title, URL, topic, pattern and difficulty).
`pnpm seed:prepkit question-approve[-dry-run] --decision=<id>`
(`scripts/prepkit-seed/question-approvals.ts`) re-verifies the pinned recording
and exact collection, the manifest identity, the ledger field allowlist (no
question text), the active derived record and full provenance and attribution
of every stored row. Any problem refuses the whole run before a write. It then
approves each pending row through `writeEditorial` (admin actor, optimistic
version, idempotency key, one `update` audit row whose reason cites the decision
and the unverified link). A row owned by another repository counts only if it is
already approved with the same slug; retired rows are refused. Reruns are
no-ops. `catalog-inventory` lists these rows as `historical-approved` because
their manifest review stays pending.

The seed also has `forward-deployed-engineer-interview-prep`
(revision 1, original, `minimum-nodes`, 39 nodes, 99 targets), for 15
reviewed roadmaps and 195 nodes in total; see "Forward Deployed Engineering subject
area" below.

### Versioned roadmap definitions and node value

`roadmap-definitions.json` is format 2. The first file is kept unchanged as
`roadmap-definitions.prompt61.json`, and `carryForwardIssues` requires every one
of its roadmaps to stay in the current file with the same title, description,
taxonomy, origin, provenance, selection, node keys, parents, titles, answers and
positions, with its old targets as a prefix of the new ones. Any other change
needs a higher definition `revision`; a node cannot be added to or removed from a
carried roadmap. `roadmap-seed[-dry-run]` refuses a file that breaks this
contract (`--previous=` overrides the snapshot path).

At revision 2 every node must have a PrepKit-authored `learningOutcome`, its
reviewed translations for the seven non-English locales
(`learningOutcomeLocales`), `effortHours` shown as advice, and at least two
targets. A node the catalog cannot support with two relevant approved records
carries `support: { level: "weak", reason }` instead of padding; a support note
on a node with two targets is rejected. Translations are stored in the nullable
`prepkit_roadmap_nodes.learning_outcome_locales` (migration 0030, CHECK: all
seven keys, 10 to 500 characters each, English outcome present). An admin edit
keeps them only while the English outcome is unchanged. The checklist shows the
outcome in the page language (English fallback marked `lang="en"`) and the
effort as "about N hours" under an "(advice)" label. Original roadmap titles and
answers stay English, so non-English pages show the localized source-language
notice for original roadmaps too.

Seed ownership is read from the roadmap's editorial audit rows: idempotency key
`roadmap-seed:v1:<slug>` is revision 1 and `roadmap-seed:r<n>:<slug>` revision
`n`. An existing slug is left alone (`exists`) when the seeder never wrote it
(`not-seed-owned`), when any other audited write touched it
(`edited-after-seed`), when it is already at the definition revision
(`current`), or when its stored tree no longer matches the definition
(`drift`). Otherwise the run upgrades it additively: nodes are matched by parent,
position and title; empty outcome, translation and effort fields are filled; new
resources are appended after the existing ones; the roadmap version is bumped and
one `update` audit row is written. Node ids, titles, answers, stored advice and
member progress never change, and definition nodes that were never created are
reported as `notPresent`, not inserted. `pnpm seed:prepkit roadmap-seed-verify`
checks a file without a database: schema and value rules, carry-forward,
derived provenance and that every target is in the reviewed listing manifest or
the published question plan.

### PrepKit original practice questions (content depth, 2026-12-09)

`prepkit_original_questions` holds practice questions written by PrepKit
editors. Each record has a slug, kind (`concept`, `coding`, `system_design`,
`behavioral`, `language`), topic, optional pattern and language, roles,
PrepKit's difficulty estimate, an optional LTR code snippet, and eight-locale
copy: title, prompt, progressive hints, a strong-answer outline, pitfalls and
follow-ups. The contract is `src/lib/prepkit/original-questions.ts`; seed files
are `data/prepkit-seed/original-questions/*.json`.

- Never an external reference: no source repository, no company link. Every
  surface shows the PrepKit-written label.
- Publication path: `pnpm seed:prepkit original-questions-import` (dry run
  `original-questions-dry-run`). It validates everything before writing,
  upserts by slug with a content hash, writes one `prepkit_editorial_audit_events`
  row (aggregate `original_question`) per change and retires removed slugs.
- Routes: `/questions/practice` (index, filtered views `noindex, follow`) and
  `/questions/practice/[slug]` (indexable, `LearningResource` JSON-LD).
- Guide pages: editorial `originalQuestionSlugs` lists selected originals.
  Topic and language guards count those matching the page facet;
  company pages never render or count them.

### Question-reference plan and pattern notes

`data/prepkit-seed/question-references.json` is the reviewed plan for every
question reference. `pnpm seed:prepkit question-references`
(`scripts/prepkit-seed/question-references.ts`) builds it deterministically
from the review manifest, the restored-production baseline inventory, the
approval decisions, the roadmap definitions, the guarded link recheck
(`question-link-recheck.json`, written by `question-link-recheck`), the
reviewed relation map (`question-relations-review.json`) and the
question path amendment (`question-path-amendments.json`). Each input is bound
by the SHA-256 of its bytes; `approved.json` is checked by slug and topic tag
instead, because every catalog import rewrites its timestamps.
`question-references-verify` rebuilds the plan and fails closed with
`question-references-stale` on any difference.

Only the two cleared question sources contribute (Tech Interview Handbook and
`envico801/Neetcode-150-and-Blind-75`), with the allowed fields only. The
records group by canonical LeetCode URL. The baseline owner is the canonical
record, and each duplicate from the other source is merged into it with its
own list memberships and evidence. Rows are not rewritten, so identities and
saved work do not change. Each canonical question has one resolution:
`approved-baseline`, `approve-under-decision` (prepared under a named owner
decision with a verified link), `staged-unverified-link` (covered by a
decision, but no permitted check verified the link), `pending-owner-decision`,
or `blocked-broken-link` (404/410).

The link recheck is guarded and sequential. It sends HEAD first. When a host
refuses HEAD (any status other than 2xx, 404 or 410), it sends one guarded GET
that is destroyed at the status line, so no body is read.
Every attempt is recorded per URL. A new record counts toward the floor and
may be published only with a `healthy` status; `question-approve` also requires
that status to be under 30 days old. Pre-existing public baseline records keep
their status and are reported separately (`baselinePublic`,
`newVerifiedPublic`, `countedTowardFloor`).

The amendment allows title, LeetCode URL, topic and list section from
the two question lists on twelve Tech Interview Handbook algorithm pages at
the pinned commit. The builder checks each file and the license by SHA-256
against the recording. URLs not already cleared become `stagedCandidates`.
They are never imported here, because they lack a verified link and these
pages give no difficulty or pattern.
`pnpm seed:prepkit question-references-floor` verifies the plan and exits
nonzero on a floor shortfall. Only `--operator-acceptance=OD-3X-03` reports
the shortfall as accepted, and a stale plan still fails.
Languages and companies stay empty unless a source evidences them; no cleared
source does. Related listings come from the roadmap node that targets the
question, then from reviewed per-topic listings whose tag and title name the
same technique. The plan also records per-topic and per-language counts
against the page-guard minimums, the floor shortfall, and the next lawful
sources.

`question-approve` and `question-approve-dry-run` now refuse to run unless the
plan is current and prepares every decision entry with the same hash and URL
and no broken link (`question-references-decision-mismatch`).

Question detail pages render PrepKit-authored pattern notes (what the pattern
is, how to recognize it, common pitfalls) for the 18 registered question
patterns. They are labeled as PrepKit study notes from
`prepkit.questionPatternGuides` and are not derived from any problem body or
solution.

## Source ingestion and attribution

The ingestion aggregate turns seven approved repositories into `pending`
listings, questions, and roadmaps. The pinned commit, license SHA-256, file
allowlist, caps, attribution party, required notice, and modification note of
each source live in `INGESTION_SOURCES` (`src/lib/prepkit/ingestion.ts`) and
must match the licensing fixture (`src/lib/prepkit/fixtures/licensing.json`).

| Source | License | Produces | Partition |
| --- | --- | --- | --- |
| `system-design-primer` | CC BY 4.0 | Exercise listings and Anki deck listings (names only) | directory |
| `tech-interview-handbook` (Grind 75) | MIT | Questions with `grind_75` membership | directory |
| `javascript-algorithms` | MIT | Algorithm and data-structure listings | directory |
| `free-programming-books` | CC BY 4.0 | Book listings from four subject sections | directory |
| `neetcode-150-blind-75` | MIT | Questions: title, pattern, difficulty, LeetCode URL, memberships only | directory |
| `data-engineering-roadmap` | MIT | Two roadmaps from the YAML files | directory |
| `coding-interview-university` | CC BY-SA 4.0 | One study-plan roadmap | share-alike |

**Acquisition.** Content is read at a full commit SHA through the GitHub REST
tree API and immutable raw URLs. Each file must match its git blob SHA in the
pinned tree; each license must match the ledger digest at the pinned commit
and at the current default-branch HEAD. No clone, script, package install, or
rendered-site request happens. YAML goes through a restricted parser (no
anchors, aliases, tags, or flow collections); Markdown becomes bounded plain
text. URLs must be public HTTPS. Files, records, and roadmap nodes are capped.

**Rights.** Only `EMBED_WITH_ATTRIBUTION` and `SHARE_ALIKE_SECTION` registry
rows can produce derived content. `LINK_ONLY` and `UNVERIFIED_BLOCKED` rows,
roadmap.sh, `kamranahmedse/developer-roadmap`, and NeetCode.io are refused by
the service before any fetch, again inside the write transaction, per record,
and by database triggers. A link-only source keeps only a manual title and URL
through the listing workflow; ingestion never writes one.

**Records.** `prepkit_ingestion_runs` (`queued → running → succeeded | failed |
quarantined`, counts inserted/updated/unchanged/rejected/retired, rejection
reasons, sanitized error), `prepkit_source_snapshots` (source, commit, path,
SHA-256, blob SHA), `prepkit_source_license_snapshots` (full license text per
commit), `prepkit_derived_records` (source key, entity, commit, path, license,
`lastSynced`, content hash, section, state, full attribution payload), open
`prepkit_ingestion_dead_letters`, and append-only
`prepkit_ingestion_audit_events`. Entity rows keep `sourceRepo`,
`sourceCommit`, `license`, `lastSynced`, and the bounded eight-key
attribution whose `notice` is the required license text. The payload adds
author, repository URL, license name and URL, and license text. Share-alike
records carry `section = "share-alike"` and license `cc-by-sa-4.0`.

**Idempotency and publication.** A record whose content hash and commit match
its provenance is unchanged and not written. Each source run commits
snapshots, entities, provenance, and its success record in one transaction
under a per-source advisory lock, so readers see the old or the complete new
state. Missing records are retired. Roadmap node IDs are deterministic, so
progress survives rebuilds. Ingestion never approves a record; editors do.

**Failure handling.** Retryable errors back off exponentially for up to three
attempts, each a new run, then open a dead letter. License, registry, and
link-only failures quarantine the source: every active derived record is
retired and marked `quarantined` until a reviewed sync restores it to
`pending`. Runs stuck `running` for two hours are closed on the next job.

**Operations.** Schedule the CLI job (`pnpm ingest:prepkit`) daily for all
sources. CI runs the
offline dry run on pull requests. The web runtime
never fetches repository content. `ingestionHealth`, `requestManualSync` and
`resolveDeadLetter` in `src/server/prepkit/ingestion.ts` are for operator
scripts; `--process-queued` runs what `requestManualSync` queued. Environment: `DATABASE_URL`
and an optional `PREPKIT_GITHUB_TOKEN`. Takedowns use `derivedRecordsForCommit(sourceId, commit)`.

**Localized chrome.** `prepkit.attribution.*` holds attribution labels, the
share-alike notice, the link-only notice, the visible source-language notice,
and license names (official names kept identical across locales);
`prepkit.ingestion.*` holds run states, health text, and error states. Ingested
content stays in its recorded source language. English source bodies use
`lang="en"` and bidi-safe rendering; PrepKit headings, summaries, metadata,
controls, disclaimers, and attribution remain localized. Silent translation of
licensed or link-only content is prohibited.

## Factual evidence

Facts that come from a manual review rather than from a repository use
`sourceUrl`, `fetchedAt`, `acquisitionMethod`, `contentHash` and `usageBasis` in
append-only `prepkit_seed_evidence`. They never get an invented repository
commit or licence. A factual listing is original PrepKit prose with null
repository, commit and licence fields, a source URL, a publisher, a content hash
and a fetch time. Permanent `LINK_ONLY` hosts cannot use this path.

`prepkit_ingestion_runs.source` distinguishes `repository` from `firecrawl`. The
second value is historical: it marks evidence rows that an earlier importer
wrote, and no current command fetches web pages. Repository runs require a
source and a commit. Origin and completed runs are immutable.

The seed commands write through the existing listing, company and question
services in one transaction, with their admin checks, audit events and optimistic
versions. A dry run rolls the same transaction back. The CLI needs an existing
admin id in `PREPKIT_SEED_ACTOR_ID`; it never creates an account.

Two further rules:

- The link health job (`pnpm seed:prepkit links`) records bounded HEAD results in
  `prepkit_seed_link_checks`, with `reviewRequired` for moved, broken or
  unverified links. It never deletes a record or changes a destination, and a
  host without a current review decision gets no request.
- `pnpm seed:prepkit coverage` derives reviewed counts from `approved.json` and
  writes each page's shortfall. Numbers alone never make a page indexable.

## Practice workflow, transport and rubric

The backend owns authorization, context, transcripts and reports. It never receives a provider credential. `interview.*` procedures
are protected, use the session member ID, and conceal foreign session IDs.
The browser transport helper is loaded by the chat leaf.

**Provider registry.** OpenRouter is the initial direct TLS transport. The
server reads only the fixed public `/api/v1/models` metadata endpoint without
credentials, allows currently listed text-input/text-output models, rejects
redirects, bounds responses to 8 MB and ten seconds, and caches the allow-list
for five minutes. Session creation checks the model against that list. Model
availability can change during a session; failure preserves the draft and
requires a new supported selection. OpenAI, Anthropic, Google and Ollama are
registered as unavailable transports until separate direct-browser evidence
exists. Arbitrary base URLs, localhost URLs and proxy fallbacks are rejected
by the absence of any base-URL input. No PrepKit server performs inference.

**Eligible model catalog.** One server function,
`eligibleInterviewModels()` in `src/server/prepkit/interview-providers.ts`,
serves both `interview.models` and session creation, which now reads it
before taking the member advisory lock (an outage fails only a new session,
not an idempotent replay). Each catalog entry is parsed on its own: `id`,
`name`, `context_length`, modalities, `pricing.prompt`/`completion` (USD per
token decimal strings) and `supported_parameters`. Eligible means text input,
text-only output, and `max_tokens` or `max_completion_tokens` when the entry
lists parameters (an absent list is "not reported" and disables the key test).
Tested exclusions: `:batch` variants, the `openrouter/` router namespace,
negative (variable) prices, expired endpoints, and id/name tokens for guard,
safeguard, safety, moderation, embeddings, translation (including `mt<n>`
families and a "translation model" description), router, apply and auto. A
malformed price becomes `null` ("unknown"); a malformed entry is skipped.
Prices are converted to USD per 1,000 tokens by exact decimal string
shifting, and the session estimate uses bigint-scaled arithmetic; the UI
formats the decimal strings with `Intl.NumberFormat`. The catalog is fresh for
five minutes; a failed refresh serves the last good catalog with
`stale: true`, retries after one minute and stops after 24 hours. The output
is `{ models: [{ id, label, inputPricePer1k, outputPricePer1k, contextLength,
outputLimit, recommended, rank? }], stale, fetchedAt }`.

Recommendations (`RECOMMENDED_INTERVIEW_MODELS`, verified 2026-10-03 and
rechecked 2026-10-06 (all six still listed, text output, `max_tokens`, no
expiration; GLM-5.3's listed prices changed and its rationale was updated)
against
`GET https://openrouter.ai/api/v1/models` and the OpenRouter docs pages
"Models", "Parameters", "Model Variants", "Errors and Debugging" and
"Authentication"). Each id was the target of OpenRouter's own
`~vendor/...-latest` alias, was text output, listed `max_tokens`, had no
expiration date and a published price. Rank is listed price, cheapest first.
A recommendation is shown only while the id is eligible, and it is not a claim
about feedback or assessment quality. No speed badge is shown: PrepKit has no
dated, described latency measurement.

| Rank | Model id | Listed USD per 1K tokens (in / out) | Rationale |
| --- | --- | --- | --- |
| 1 | `openai/gpt-6-luna` | 0.0001 / 0.0005 | `~openai/gpt-luna-latest` target; lowest price |
| 2 | `deepseek/deepseek-v4.1-flash` | 0.0003 / 0.0012 | `~deepseek/deepseek-flash-latest` target |
| 3 | `google/gemini-3.8-flash` | 0.00075 / 0.00375 | `~google/gemini-flash-latest` target |
| 4 | `z-ai/glm-5.3` | 0.0014 / 0.0044 | `~z-ai/glm-latest` target; text-only input |
| 5 | `anthropic/claude-sonnet-5.5` | 0.002 / 0.01 | `~anthropic/claude-sonnet-latest` target; mandatory reasoning |
| 6 | `openai/gpt-6.1-sol` | 0.002 / 0.01 | `~openai/gpt-sol-latest` target; mandatory reasoning |

**Practice setup controls.** The member page shows OpenRouter as the only
provider, followed by a "More providers coming soon" line whose tooltip names
OpenAI, Anthropic, Google and Ollama as not yet available;
none is selectable. The model picker is a WAI-ARIA 1.2
combobox (Recommended and All models groups, type-to-filter, polite result
count, retry). The catalog loads when the page is idle or the picker is used.
The default is the remembered model id (guarded `localStorage`, model ids
only) while it is still eligible, else the highest-ranked available
recommendation; a retired choice falls back with a visible notice. The key
field is a password input with an `aria-pressed` show/hide toggle and local
shape hints. **Test key** lives in `interview-browser.ts`: one pinned
OpenRouter request with a fixed synthetic prompt and a one-token output cap,
offered only when the model lists that parameter. Input and reasoning tokens
can still be billed. The outcome is a closed enum (`success`, `invalidKey`
401, `insufficientBalance` 402, `rateLimited` 429, `tokenMinimum` 400,
`network`, `providerFailure`); error bodies are never read, and the test makes
no PrepKit call or reservation. The page links the official
key page `https://openrouter.ai/keys` and OpenRouter's data-collection terms,
and shows an estimated session cost with its assumptions (12 answers at 3,000
input and 500 output tokens, plus a 10,000 / 2,000-token report) using
separate input and output prices. Unknown prices stay unknown.

The AI SDK packages are pinned: `ai@7.0.116`, `@ai-sdk/openai@4.0.78`,
`@ai-sdk/anthropic@4.0.65` and `@ai-sdk/google@4.0.82`. Only the OpenAI-compatible
adapter is active, targeting OpenRouter chat completions. The other adapters
are installed but not imported into a browser or server inference registry.
The browser uses `streamText` for turns and `generateText` plus strict Zod
validation for JSON reports. It makes no automatic retries. Streaming and
report calls time out after 120 seconds. No tools or downloaded input is used.

**Key lifecycle.** The helper takes a caller-held key for one direct request;
it does not persist it. The practice UI owns the key's lifecycle: it clears the key on sign-out and at
session end. Page memory is the
default; only the opt-in tab vault and the OAuth PKCE record touch
`sessionStorage` (see "Member practice UI"). Neither localStorage
nor a PrepKit header/body is a key channel. The credential-bearing fetch pins
the exact TLS origin/path, omits cookies/referrers and rejects redirects.
SDK telemetry and warning logging are disabled; exceptions become constant
localized error keys. Exact-key and known-key-shape redaction covers generated
text, including partial streaming suffixes. Backend inputs reject known secret
shapes. This is defense in depth, not a general arbitrary-secret detector.
No interview request errors are logged by the tRPC adapter, even in development.

`pnpm guard:interview-secrets` runs before the production build. Its AST scan
prohibits provider-credential identifiers outside the browser transport and
forbids persistence, logging, tracking and server imports in that transport.
It also asserts the fixed transport safety settings. This is a bounded static
boundary guard, not a proof against every possible JavaScript alias or XSS.
Do not add telemetry, third-party tracking or unsafe rendered provider HTML.

**Schemas.** Migration `0018_prepkit_interviews` introduces these tables:

- `prepkit_interview_sessions`: owner, creation request ID/hash, mode, persona,
  independently chosen interview language, optional company, provider/model,
  active/completed/abandoned state and start/end times.
- `prepkit_interview_attempts`: one idempotent request per session, member draft,
  reserved/accepted/released/expired state, timestamps and expiry. Failed and
  expired draft copies are cleared on release/expiry; accepted turns remain.
- `prepkit_interview_turns`: ordered member/assistant text, attempt, timestamp
  and SHA-256 normalized question fingerprint for assistant turns.
- `prepkit_interview_reports`: one report per session, evidence/tips,
  not-assessed criteria and explicit `untrusted_browser_feedback` provenance.

All tables cascade on account erasure. Session deletion cascades its attempts,
turns and report. `read` returns the
owned transcript and pending attempt for export/recovery. `delete` is
idempotent. Completed reports are immutable through the API. Session completion
requires no live unexpired reservation. The API caps a session at 100 transcript
turns, or 50 member/assistant pairs, as a bounded context safety limit.

**State.** `create → prepare → browser provider call → complete`
accepts one member message. `release` handles provider/network/cancel failures;
a caller retries with a new request ID after release/expiry. While awaiting
commit acknowledgement, retry `complete` with exactly the same request ID and
response. Repeating `prepare` returns the original reservation. `read` recovers
its ID and draft after refresh. Only one pending reservation per member is
allowed, with a five-minute expiry. A changed replay conflicts. Report completion
is idempotent for equal validated content.

A per-member PostgreSQL advisory transaction lock serializes state changes. There
is no daily limit. Shared sliding-window attempt budgets are 30 requests per member
and 60 per trusted IP per minute, including failures; errors return the limit and
its reset time.
Browser callbacks are untrusted and cannot prove provider usage.

**Prompt and report.** Fixed instructions cover practice-only use, one question
at a time, probing, no revealed solutions, the selected persona/language, and
technical/coding, STAR, system design or GenAI practice. GenAI covers RAG,
evals, safety, token flows, prompt caching and model tiering. The last 40
assistant questions and fingerprints are supplied as untrusted context;
normalized exact repeats are rejected on acceptance. Paraphrase avoidance and
answer withholding remain model instructions, not guarantees of model behavior.
Company context contains approved, dated policy evidence, round scope, stale
state and the always-visible recruiter-confirmation disclosure key. Unknown
or stale evidence never grants permission. Ingested question bodies never enter
the instructions.

Rubric criteria are correctness, communication, trade-off reasoning and AI
fluency. Scores 1–4 mean major gaps, partial reasoning, sound reasoning with
small gaps, and clear validated reasoning with justified choices. Each assessed
criterion needs exact excerpts from identified member turns and improvement
tips. No evidence means `{status:"not_assessed", score:null, evidence:[]}`.
`notAssessed` must match the criterion states. Invalid evidence is downgraded
to not assessed. Assistant text and foreign turn IDs cannot establish evidence.
Reports are unverified practice feedback, never a hiring prediction or an
authoritative AI assessment. UI locale and interview language are independent.

**Deferred alternatives.** Direct-provider CORS/streaming/error compatibility
requires the external drill recorded in the execution ledger. Encrypted storage
is non-default v2 documentation only: a per-member envelope key, AES-GCM,
a server wrapping secret in KMS, short TTL, revocation and erasure would require
a separately reviewed threat model and explicit opt-in. No envelope keys,
wrapping secrets, ciphertext column or key storage are implemented. Voice
(STT/TTS/WebRTC) and Judge0/Piston sandbox work remain v2. Prior-art references
are IliaLarchenko/Interviewer (Apache-2.0), mockinterview.live and
Shashankraj72777/ai-mock-interview (MIT); no prior-art code was copied and these
license labels are the task's references, not a new license verification.

## Design system and role shells

The visual tokens, primitives, public and member shells, email magic-link
account access, safe-return rules, and route metadata
policy are documented in [`docs/prepkit-design-system.md`](prepkit-design-system.md).
Shell routes live under `src/app/[locale]/(prepkit)/`; shared logic lives in
`src/lib/prepkit/{shell,account-access,anonymous-state,metadata}.ts` and
`src/server/prepkit/{shell-viewer,magic-link-state}.ts`.

## Public directory projection

The public page families resolve approved entities through the existing owning
aggregates. `prepkit_directory_pages` holds reviewed original eight-locale copy
and explicit entity selections, with pending, approved and retired publication
states. It is a read-only web projection. Numerical coverage and original editorial copy
must both pass before a page enters static parameters, discovery or HTML.

The templates, minimums, keyword mapping, URL policy, source rendering,
structured data, cache invalidation and performance budgets are documented in
[the directory SEO contract](seo/prepkit-directory.md).

## Detail pages and member interactions

Four detail surfaces exist. Listing and question details are new routes,
`/[locale]/listings/[slug]` and `/[locale]/questions/[slug]`. Company and
roadmap details are the approved company and role programmatic pages
(`/companies/[slug]`, `/roadmaps/[slug]`), rendered with member actions, key
facts, and the interactive progress checklist. A second company or roadmap URL
would compete with the programmatic page for the same intent, so none exists.

**Read models.** `src/server/prepkit/detail-pages.ts` reads only approved
records through the listing and company readers. Related listings reuse
`searchListings` with the anchor excluded; related questions share the topic.
Programmatic parents are the approved directory pages that select the item,
plus its category, type, or topic index. `guardDetailRequest` runs in the public
layout, above the loading boundary, so an unpublished slug answers 404.

**Indexing.** A listing page is indexable unless its source is link-only
(registry `LINK_ONLY` or a permanently link-only URL such as roadmap.sh or
NeetCode.io); link-only pages are `noindex, follow`. Question pages are always
`noindex, follow` because the problem statement stays on the original site;
topic and company pages remain the index targets. Every detail page exports
localized metadata with a self-canonical and renders breadcrumbs, FAQ, and
(for courses) `Course` JSON-LD through `src/lib/seo/jsonld.ts`.

**Attribution.** Every detail page renders the attribution footer with
license name, source repository link, full commit (shortened for display),
and last-synced date from the server payload. CC BY-SA listings place the
derived description inside a labeled share-alike section with the
share-alike notice. Link-only listings render the title, outbound URL, and
the link-only notice; no description, body, image, or ordering. Question
bodies are never rendered on public pages.
Ingested titles and descriptions keep their source language (`lang="en"`) and
render the localized `prepkit.attribution.sourceLanguageEnglish` notice beside
source bodies. Mixed-direction URLs, repositories, identifiers, code, email,
and amounts use semantic bidi isolation; code remains LTR.

**Language governance.** `quality/translation-glossary.md` owns PrepKit terms,
fixed BYOK/price/AI-policy meanings, and the translations that require
qualified native-language legal or privacy review. Catalogs, localized
manifests, email templates, backend errors, metadata, JSON-LD chrome, and
accessible names retain exact eight-locale structural and ICU-argument parity.
Run `pnpm i18n:parity`, `pnpm i18n:hardcoded`, `pnpm i18n:glossary`, and
`pnpm i18n:references` after any user-facing copy change. Money and dates are
formatted by code, never frozen into translated prose.

**Company policy.** The company page shows `allowsAI`, notes, source, source
date, last-checked date, the recruiter reminder, and a visible stale or
unverified state. Stale or unverified rows display as `unknown` in both the
notice and the key facts.

**Favorites.** `prepkit_favorites` is unchanged and unlimited. Detail pages
read one item's state with `roadmaps.favoriteState` and write with
`roadmaps.toggleFavorite` (explicit desired state, optimistic update, rollback
on error). Guests save to the version 1 `prepkit:guest-state` payload in
`localStorage` (`src/lib/prepkit/guest-state.ts`). After sign-in, a member sees
one offer to add that work. The merge request ID is a hash of the payload, so a
double click, retry, or second tab replays instead of duplicating. Local data
is cleared only after the server accepts the merge. An unknown future version is kept and never sent.

**Progress.** The roadmap checklist is server-rendered (titles, answers, and
resource links in raw HTML) with one native checkbox per step. Members write
through `roadmaps.setNodeComplete` with the stored version, one write at a
time. `CONFLICT` reloads the latest progress and says so. Guests track steps on the device
and merge them after sign-in.

**Upvotes.** `prepkit_listing_upvotes` (migration 0020) stores one row per
member and listing. `listings.setUpvote` takes the desired state, locks the
listing row, and moves the `upvotes` counter only when the member's row
changes. The counter update bumps the listing revision, so search cursors
restart as documented above. Guests see the count and are asked to sign in
only when they press the button. Limits: 120 per IP and 60 per member per
minute.

**Reports and suggested edits.** `prepkit_item_reports` (migration 0020)
stores the member, target type and ID, reason (`broken_link`, `incorrect`,
`attribution`, `outdated_policy` for companies, `other`), details (1 to 1,000
characters), locale, status (`open`, `resolved`, `dismissed`), and a request
ID unique per member. `submissions.report` checks that the target is approved,
replays an identical request, and conflicts on a reused ID with other content.
A report never edits the item; an operator reviews it and changes its status in
the database. The form names the item, keeps the draft in
`sessionStorage` under the `prepkit.` prefix while a guest signs in, and
reopens on return. Limits: 20 per IP and 10 per member per hour.

## Member practice UI

The private member route `/[locale]/member/interviews` runs the practice
workflow through `useChat` with a custom direct-browser transport. It does
not introduce a server inference endpoint, custom base URLs or
alternative report trust. The provider matrix remains
OpenRouter enabled and OpenAI/Anthropic/Google/Ollama unavailable. Public
company and roadmap links prefill the company identifier or role context.
The role is part of the member's editable opening message, not a new trusted
server prompt field. Company policy warnings remain visible and
retain source, date, unknown/stale meaning and recruiter caveats.

`InterviewKeyEntry` lives inside the existing credential-bearing browser
module. It keeps the credential in a ref and returns only opaque operations
and a redactor. By default, leaving or refreshing the page clears it
(`pagehide`); the member must enter it again. The UI never places the key in
forms, cookies, localStorage, server props or logs, and never in a
URL. Password-manager hints are advisory; neither memory nor `sessionStorage`
defends against XSS or a compromised browser/extension. The
exact provider TLS endpoint is allowed by the document CSP and pinned again
by the no-redirect transport. The member pays the provider directly and the
provider's retention terms apply.

**Opt-in tab vault.** "Keep my key for this tab" (`prepkit.practice.key.keep.*`)
is off by default and shown only to a signed-in member. When ticked, the key
is also written to this tab's `sessionStorage` under `prepkit.byok.tab` as
JSON `{ owner: <member id>, key }`, so a refresh or a back/forward-cache
restore keeps it. A record whose owner differs from the signed-in member, or
whose key fails the shape check, is discarded on read. It is removed by tab
closure (browser), Clear key, unticking, sign-out (`clearSessionScopedState`
removes every `prepkit.*` session key) and a session that ends elsewhere
(`session-watcher.tsx` calls `clearInterviewTabKey`). Browser session restore
can bring it back, and any script on the page can read it; the member-facing
copy says so.

**Connect with OpenRouter (OAuth PKCE).** The browser creates a random
verifier and state, stores `{ verifier, state, owner, keep, at }` in
`sessionStorage` under `prepkit.byok.pkce`, and navigates to
`https://openrouter.ai/auth` with an S256 `code_challenge`, the state and
`key_label=PrepKit`. OpenRouter redirects back to the practice page with
`?code=…&state=…`; the page removes both from the address bar with
`history.replaceState`, reads and removes the pending record once, checks
owner, state and a 10-minute age, and POSTs `{ code, code_verifier,
code_challenge_method: "S256" }` directly to
`https://openrouter.ai/api/v1/auth/keys`. The returned key is adopted like a
pasted one (and kept for the tab only if the member had ticked the option).
OpenRouter documents the code as single use with a 10-minute expiry
(checked 2026-10-07); it is useless without the verifier, which never leaves
the tab. Because the code arrives in the page URL, the PrepKit server's
request for that page (and its access logs) can see the one-time code, never
the key or the verifier. The key belongs to the member's OpenRouter account.

**Guard exception.** `scripts/guard-interview-secrets.mjs` still rejects
storage sinks in `interview-browser.ts`, with one exception: a direct
`window.sessionStorage.getItem/setItem/removeItem` call passes only when its
first argument is the string literal `prepkit.byok.tab` or
`prepkit.byok.pkce` and the call sits directly inside a function declaration
whose name starts with `tabVault`. Aliased storage objects, computed keys,
nested arrow functions and `localStorage` still fail.

The UI states are setup, creating, ready, streaming, saving, report generation,
completed and recoverable failure. It reserves before provider invocation,
releases failed attempts and keeps an accepted-response acknowledgement for
an identical retry. It reads transcripts and pending work through the owned
`interview.read` procedure. Key-free draft/acknowledgement data uses tab-scoped
storage keyed by member ID, so it survives refresh, navigation and sign-in in
that tab. Saved transcripts survive tab closure; the key (including a key
kept for the tab) and unsent tab draft do not, except where browser session
restore brings the tab's storage back. A storage failure is shown rather than claiming persistence.

Accepted work remains visible. Errors guide
retry without leaking provider exceptions. Final reports retain exact member
evidence, scores, tips and explicit not-assessed criteria, with the existing
untrusted-feedback provenance. Export includes saved turns as Markdown.

Streaming uses a polite live log, plain text and bidi isolation; the elapsed
timer is excluded from live announcements. The keyboard composer preserves
newlines and IME composition. The full UI/key lifecycle, provider matrix,
recovery limits and accessibility contract are in `docs/prepkit-design-system.md`.

### Landing answer handoff

A "try one question" answer from the landing page reaches Practice through
`saveAnonymousHandoff`/`readAnonymousHandoff` in `anonymous-state.ts`. The
key-free envelope `prepkit.anon.v1.interviewDraft` (7-day expiry, 64 KiB cap,
credential-shape refusal) is written to `localStorage` for the cross-tab
magic link, mirrored into `sessionStorage` for the same tab, and held in page
memory when both refuse. The value is `LandingPracticeDraft` with a stable
`questionId` (`landing:<mode>` or an approved question UUID). URLs carry only
`mode`, `draft=1` and a question id, never answer text.

On mount, Practice writes the answer into `PracticeWork.draft` and shows it
in an editable first-message field before any key is entered. When the tab
already has a session, an unsent draft or a pending attempt, or when the page
opened without `draft=1`, it offers an explicit use/keep (or use/discard)
choice instead. The handoff is cleared only after `savePracticeWork` returns
true or the member discards it; a failed save keeps it and explains the
same-tab limit. Sign-out clears the handoff with the other anonymous drafts.
Restoring sends nothing: the answer still goes through the normal
reserve-and-complete flow and its idempotent request ids.

### Practice setup steps

Practice setup keeps the order **Choose question → Interview
settings → Connect key** and ends with a short review before Start (visible
titles "Pick your interview", "Make it yours",
"Connect your AI" and "Ready?"). Each step has one primary action, a heading
that receives focus on entry, and Back; the review step shows an editable
summary of every earlier step.

- **Choose question:** a catalog question (filtered by mode, title search,
  difficulty and topic, or Random with the last-40 rule; a random or
  preselected question opens on the catalog page that holds it), the question carried from a "Practice this" link, the
  landing answer handoff (`landing:<mode>`, which counts as chosen), or "Let
  the interviewer ask". Changing the mode removes a catalog question whose
  mapped mode no longer matches, with a notice; the answer text is kept.
- **Interview settings:** mode, style, language, company and role.
- **Connect key:** OpenRouter as the only provider plus a "More providers
  coming soon" line, the model combobox (Recommended and All models groups,
  listed prices per 1M tokens), the key with the "Get an OpenRouter key" link
  beside it, Test key and Clear key (each disabled with a visible reason),
  provider charges and retention terms.
- **Review:** editable summary, the estimated session cost with its token
  assumptions (always visible), and Start practice.

Non-secret setup state is kept per tab in sessionStorage under
`prepkit.practiceSetup.v1.<owner>` (size-bounded, secret-shaped values
refused, cleared on sign-out with the other `prepkit.*` keys). It is restored
on refresh or auth return when the page opens with the same question, mode,
company and role, and  whenever the plain Practice page opens
with no intent in the URL, so a return visit resumes the step, mode, question,
company and role. A different intent starts fresh. The provider key is never
part of it; the key field
stays mounted but hidden across steps so going back does not discard it, and
a refresh forgets it unless the member opted to keep it for the tab
(`prepkit.byok.tab`, see "Member practice UI").

Every disabled primary action names its reason through `aria-describedby`:
missing question, model or key, a key test that returned invalid or
insufficient balance, offline, catalog loading, or a request in flight.

## Member area and account

Routes and states are documented in
[`docs/prepkit-design-system.md`](prepkit-design-system.md#member-area).
The server contract is `account.*` (`src/server/trpc/routers/account.ts`,
service `src/server/prepkit/account.ts`) plus the existing `members.access`
and `interview.*` procedures. Every `account` procedure is
a `protectedProcedure` that takes the member id and email from the session;
no input names a user or role.

**Aggregate additions (migration `0021_prepkit_member_account`).**

| Table | Role |
| --- | --- |
| `prepkit_member_preferences` | One row per member: `locale` (one of the eight or null), `newsletterOptIn` with `newsletterConsentAt` (a check keeps them consistent), `submissionEmails` (default true), `updatedAt`. Cascades with the user. A missing row means the defaults. |
| `prepkit_account_audit_events` | Append-only: `profile_updated`, `preferences_updated`, `data_exported`, `account_deleted`, unique per member, type, and request id. Payload holds field names and counts only. No user FK; a trigger rejects UPDATE and DELETE. |
| `prepkit_submissions.submitter_deleted_at` | Set when the submitting member deletes the account. The identity and guest-pending checks accept it, so a submission stays as moderation evidence with no submitter identity. |

**Reads.** `account.overview` (five newest saved items with titles, totals
per kind, roadmap progress with node totals, five newest practice sessions
with per-criterion rubric status and score), `account.saved` (24 per page,
optional kind), `account.progress`, `account.profile`. Saved items whose
target is no longer approved return no title or slug.

**List actions.** Each saved row has a remove control
(`roadmaps.toggleFavorite` with `favorite: false`). Saving requires an
approved target; removing does not, so an item that is no longer listed can
still be cleared. Each recent practice session has a delete control
with one confirmation step (`interview.delete`, owner-scoped and idempotent);
it removes the session, its transcript and its report. The page is read again
after either action.

**Practice history and trends.** Overview's Recent
practice and `/[locale]/member/interviews/history` share one row component:
mode, status and date, the approved catalog question if any, per-criterion
scores with `not assessed` written out, and resume / view feedback / open
transcript links (all `/member/interviews?session=<id>`, which the practice
page re-reads for the session member, so a foreign id opens nothing) plus the
existing delete control. `account.interviewHistory({ cursor?, limit 1..50,
default 20 })` is a keyset page over `(started_at, id)` descending, scoped to
the session member; the opaque cursor carries the microsecond `started_at`
and id, and a malformed cursor fails `BAD_REQUEST` (the page then shows the
newest page with a notice). A cursor built from another member's session only
positions the page and never returns their rows. `account.interviewTrends`
returns accepted reports
(report rows exist only after server evidence validation; completed
sessions only), newest 200, grouped by mode and `INTERVIEW_RUBRIC_VERSION`
(`src/lib/prepkit/interview-history.ts`; reports carry no version, so all
current reports are version 1). A criterion without evidence is `null`, drawn
as a gap and listed as "Not assessed" in the table equivalent, never as zero;
averages use assessed scores only. The history page is private (`noindex, nofollow`)
and is linked from Recent practice and the practice page.

**Writes.** `account.updateProfile` (name up to 80 characters),
`account.updatePreferences` and `account.updateLocale` each append an audit
event. `account.updateLocale`  sets only the preferred
locale, or clears it with `null`, and keeps the email choices; the header
language menu calls it for a signed-in member. The locale order is profile
locale, then the `NEXT_LOCALE` cookie (an explicit choice on this device,
see `src/lib/i18n/locale-preference.ts`), then the URL. The submission
decision email is skipped when the submitting member turned
`submissionEmails` off.

**Export.** `account.exportData` returns the member's account, preferences,
favorites, progress, interview
sessions with transcripts and reports, upvotes, item reports, and
submissions, then records `data_exported` with counts. No provider key exists
to export.

**Deletion.** `account.deleteAccount` requires the typed email to match the
session email (`accountDeleteConfirmMismatch`). In one transaction it locks the user, records
`account_deleted` with counts, decrements upvote counters for the member's
votes, anonymizes their submissions, and deletes the user row. Sessions,
roles, preferences, favorites, progress, interviews, upvotes, and reports
cascade. Moderation, retention-audit, and account-audit rows remain, as do
purchase rows that an earlier version wrote. A restricting reference (for example
a company-verification record) aborts with `accountDeleteBlocked` and nothing is
deleted.

**Limits.** `prepkit.account.read` 120/min per IP and 60/min per member;
`write` 60 and 30 per 10 minutes; `export` 10 and 5 per hour; `delete` 10 and
5 per hour.

## Editorial write contracts

No API procedure edits editorial content. The seed and ingestion commands call the
owning writers (`writeListing`, `writeEditorial`, `writeRoadmap`) with an actor
whose `admin` role is re-read in the transaction. Writes are idempotent per actor
key and append immutable audit evidence.

**Ingested listing provenance.** An ingested listing (derived content, a
pinned `sourceCommit`, or a `git` / `github-api` / `firecrawl` acquisition)
keeps `sourceRepo`, `sourceCommit`, `license`, `lastSynced`, `contentMode`,
and `attribution`. `writeListing` rejects an update that changes them with
`BAD_REQUEST`.

**Promotion end date.** `prepkit_listings.promotion_ends_at` is nullable and
allowed only on a featured or sponsored listing. Public search and detail reads
report `featured: false` and stop ranking a listing first once its end date
passes; the sponsored label and disclosure stay visible.

**Roadmaps.** `writeRoadmap` is audited in `prepkit_editorial_audit_events` with
`aggregate = 'roadmap'`, and `prepkit_roadmaps.version` gives optimistic
concurrency. It creates `original` roadmaps only. The payload is a flat tree
(`roadmapEditorData`): one root, known parents, no cycles, unique sibling
positions, up to 300 nodes and 30 resources per node. A node keeps its
existing `id` to keep member progress; the service replaces the tree
parent-first in one transaction and strips deleted node ids from member
progress (bumping the progress version). Resources are an approved listing,
a question, or an external link with party and notice. Slugs are stable. A
`derived` roadmap accepts only `roleId`, `topicId`, and `status`. Migration 0022
lets a question or derived roadmap be retired even when its source rights changed;
un-retiring re-runs the rights check.

## Newsletter, submission UI and badge

**Optional badge.** Submission approval is free and never depends on a link, a
badge or a payment. `decideSubmission` does not check the badge. The listing kind
is stored as `free_with_badge` for schema stability, and the UI calls it a free
listing. The badge is offered only on the status page of an approved listing. The
public form always submits the free kind; `paid` and `sponsored` are reserved
kinds that no public page reaches.

### Newsletter (double opt-in)

`prepkit_newsletter_subscribers` is its own aggregate, never a legacy table:

| Column | Meaning |
| --- | --- |
| `email` | Lowercased address, present only while `pending` or `confirmed`; cleared on unsubscribe |
| `email_hash` | SHA-256 of the normalized address, unique; kept after unsubscribe as the suppression entry |
| `status` | `pending -> confirmed -> unsubscribed`; `unsubscribed -> pending` only through a new sign-up and a new confirmation |
| `source` | `home`, `detail`, `interview_report`, `newsletter_page` (or `member_settings`, reserved) |
| `consent_version`, `consented_at` | The exact consent sentence version (`NEWSLETTER_CONSENT_VERSION`) and when it was given |
| `confirmation_sent_at`, `confirmed_at`, `unsubscribed_at` | Proof timestamps; a check constraint keeps them consistent with `status` |
| `frequency` | `weekly` or `monthly` |
| `token_version` | Bumped on each confirmation request and on unsubscribe; invalidates older confirmation links |

`prepkit_newsletter_consent_events` is append-only proof (`requested`,
`confirmed`, `preferences_updated`, `unsubscribed`) with subscriber id, source,
consent version, locale, and time. It never stores the address. A trigger
rejects UPDATE and DELETE.

Flow and rules:

- The form has one email field and an unticked consent checkbox. The server
  answers `check_inbox` for every address, so the form cannot reveal whether
  someone is subscribed. A confirmed address gets no new email; a pending one
  is re-sent at most once per five minutes.
- Links are HMAC-SHA256 signed (`PREPKIT_NEWSLETTER_SECRET`, or a key derived
  from `BETTER_AUTH_SECRET`). Confirmation links expire after 48 hours and are
  bound to `token_version`. Manage/unsubscribe links do not expire. Page links
  carry the token in the URL fragment; only the RFC 8058 endpoint uses a query.
- Confirmation needs a button press on `/{locale}/newsletter/confirm`; opening
  the link alone never confirms, so mail scanners cannot subscribe anyone.
- Every email carries a manage link and an unsubscribe link. Confirmation
  emails also send `List-Unsubscribe` and `List-Unsubscribe-Post:
  List-Unsubscribe=One-Click`; `POST /api/prepkit/newsletter/unsubscribe` is
  idempotent and reveals nothing.
- Unsubscribing clears the address, keeps the hash, and sends one receipt.
- Rate limits (`src/server/prepkit/growth-rate-limits.ts`): subscribe 10 per IP
  per hour and 3 per email hash per day; manage/confirm 30 per IP and 20 per
  token hash per 10 minutes. The bot-defense hook applies to sign-up.
- Retention: unconfirmed rows are deleted after 7 days
  (`pnpm newsletter:retention`, scheduled daily).
  Consent events hold no address and are kept as proof.
- Member settings keep their own explicit `newsletterOptIn`
  preference. A future issue sender must treat the union of confirmed
  subscribers and opted-in members (address verified by magic link) as the
  audience, deduplicated by email hash and minus suppressed hashes. This
  release sends no issues and no marketing email.

### Submission UI

`/{locale}/submit` is public and needs no account: URL, title, type, up to
three categories, a short original description (500 characters in the UI),
publisher, level, and price model. `submissions.duplicateHint` checks the URL
on blur and reveals only an approved listing's public slug/title or that the
URL is already in review. Guests confirm with the emailed code; members submit
directly; "Sign in instead" returns to the same form. The draft is saved in
`localStorage` (`prepkit:submission-draft:v1`), the email only in
`sessionStorage`, and both survive sign-in, refresh, and errors. The private
status link is `/{locale}/submit/status#token=...`; the token stays in the
fragment and is also saved on the device. The status page covers draft,
pending, approved, rejected, and needs-changes, including edit and resubmit.

### Do-follow badge

- `GET /api/prepkit/badge?theme=light|dark&locale=xx` returns a static,
  script-free SVG with a localized label and `<title>`, `Cache-Control:
  public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`,
  `Cross-Origin-Resource-Policy: cross-origin`, and a `default-src 'none'`
  CSP.
- `badgeSnippet` builds `<a href="{APP_URL}/{locale}/listings/{slug}"
  data-prepkit-badge><img... alt="Listed on PrepKit"></a>`, with no `nofollow`.
  The host comes from `NEXT_PUBLIC_APP_URL`.
- `submissions.verifyBadge` (public, status-token scoped, 20 per IP and 6 per
  token hash per hour) runs the badge verifier: https only, no
  credentials, every DNS answer and redirect hop screened against private,
  loopback, link-local, test, multicast, and reserved ranges, IP-pinned
  requests, at most 3 redirects, 5-second timeout, 1 MB cap, HTML only, no
  compressed bodies. A pass records `badge_verified_at` and schedules a weekly
  recheck; a failure after an earlier pass retries daily and flags the
  submission for review without unpublishing; a failure that never passed is not retried.

## Legal, attribution and correction surfaces

The public `/[locale]/legal` inventory is versioned by `src/lib/prepkit/legal.ts`.
It includes the Terms, privacy/storage/rights, source
licenses, BYOK and trust policies in all eight locales. Operator facts are optional validated deployment
configuration, never inferred from the product domain or a developer account.
Missing facts are visibly unconfirmed; no launch/compliance approval is implied.

The attribution page is generated from the source/license registries. It lists
registered restricted and blocked sources as well as eligible sources; it is not
an assertion that a source was ingested. Derived records keep their actual
source, commit, license, last-synced and modification evidence on the public
page. CC BY-SA derivatives stay in their labeled share-alike section; roadmap.sh
and NeetCode.io stay link-only. AGPL-3.0 applies to application code, not a
relicensing of upstream works. Footer/About/Open source offer corresponding
source through the configured public repository or Contact; unsupplied operator
contacts and repository publication remain explicit external review items.

Each listing, question, roadmap and company has a contextual correction link.
The public takedown instructions send a signed-in member's scoped, retry-safe
form through `legalReports.create`, reusing `prepkit_item_reports`. A transaction
adds an immutable `prepkit_editorial_audit_events` receipt keyed by report ID,
containing actor/target identifiers, reason code and request hash, never the
submitted details or provider key. Guest drafts and the affected target survive
sign-in in key-free browser storage. General copyright notices can use the
configured contact path without an account; delivery requires a supplied
operator contact.

Intake never changes publication state, and no page lists the reports: an
operator reads `prepkit_item_reports` in the database. Nothing here creates DMCA
safe-harbor status. The site sets no optional cookie and loads no analytics, so it
has no consent panel; the cookie page lists the necessary storage.

### Reviewed repository catalog

`pnpm seed:prepkit` adds `catalog-prepare`, `catalog-links`,
`catalog-dry-run`, `catalog-import` and `catalog-inventory`. The review
manifest `data/prepkit-seed/repository-catalog.json` lists every identity the
pinned recordings produce (source, key, kind, content hash, title, URL) with a
review decision and HEAD-only link evidence. Validation rejects a manifest that
differs from the reacquired identities in any field or count.

Publication needs an approved entry with healthy 2xx link evidence that still
matches the canonical entry URL and is at most 30 days old. The import runs the
source syncs and the existing listing, roadmap-editor and seed-evidence writes
in one transaction under an existing admin. It aborts on any sync that fails or
would retire a record and on an approved key without a derived record; a dry
run rolls back the same transaction. Questions owned by another repository's
active record count as duplicate references.

Reviewed hashes also gate ordinary ingestion. An existing derived record is
replaced only when its new content hash equals the reviewed hash for its key;
otherwise the sync keeps the published content, provenance and associations.
`pnpm ingest:prepkit` reads the same manifest and demotes approvals with link
evidence older than 30 days to pending. Without a manifest, a sync can stage
new rows but cannot change existing ones.

Records approved before the manifest existed keep their status and content.
`catalog-inventory` separates current reviewed, historical approved, pending
and duplicate-reference records and checks them against `approved.json`.

### Reviewed listing editorial

A listing may carry one reviewed PrepKit editorial in
`prepkit_listings.editorial` (validated by `listingEditorial` in
`src/lib/prepkit/listing-editorial.ts`). It is PrepKit's own prose, separate
from the licensed `description`: a summary of purpose and audience, three to
six coverage points, study advice, scope and limitations, and access/format,
in all eight locales, each locale within the 2,000-character description
limit. It also records stated levels (`early-career`, `mid-level`, `senior`,
or none), a format, the review time, and an evidence list that ties claims to
repository paths and their SHA-256 at the pinned commit.

- Binding: `sourceContentHash` must equal the listing attribution's
  `contentHash`. Public reads (`listingBySlug`, `searchListings`) return the
  editorial only while that holds. An upstream refresh that a later review
  approves changes the hash, so the old editorial is kept in the row but
  hidden until someone reviews it again and writes a new binding.
- Writer: `writeListingEditorial` (`src/server/prepkit/listing-editorial.ts`)
  is the only writer. It requires an admin, the current listing version and an
  idempotency key, refuses LINK_ONLY, UNVERIFIED_BLOCKED, non-embeddable and
  permanently link-only listings, and appends a listing audit event without
  changing the lifecycle status. A `null` editorial removes it. Ordinary
  ingestion and the admin listing editor never touch the column.
- Search: `editorial_search` holds the English summary and coverage and feeds
  the generated search vector at weight D, below title, taxonomy and
  description. A check constraint keeps it empty when there is no editorial
  and requires a bound hash when there is. Migration 0028
  made that constraint stricter; see the next section.
- Rendering: the listing detail page shows a server-rendered "PrepKit
  overview" after the licensed description, labels the study advice as
  PrepKit's suggestion, and lists the evidence paths LTR. Cards and directory
  results show the localized summary in place of the English excerpt when a
  current editorial exists. Metadata descriptions use the localized summary.
- Seeding: `data/prepkit-seed/listing-editorial.json` holds reviewed entries
  keyed by source identity and content hash. `catalog-dry-run` and
  `catalog-import` verify every evidence path against the source's allowed
  files and every hash against the recordings, then apply entries for approved
  manifest identities inside the catalog transaction. An identical stored
  editorial is left alone, so replay changes nothing. `catalog-inventory`
  reports `editorial-not-current` for any approved entry whose stored
  editorial differs.

### Catalog taxonomy, value fields and page candidates

Taxonomy fixture `2026-10-03.1` adds two facets and changes no existing ID,
slug or sort order:

| Facet | Evidence (upper bounds, not yields) | Planned records |
| --- | --- | --- |
| Role `security-engineer` | OWASP Cheat Sheets 136, WSTG 147, ASVS 27 and Top 10 10 paths (share-alike section); Free Programming Books "Security & Privacy" 26 URLs; School of SRE security paths; nine Engineering Playbook DevSecOps paths | 50 listings; a role page also needs an original roadmap of at least 8 nodes |
| Topic `security` | Same sources; supports `best-security`, which already existed as a candidate | 50 listings and 0 questions. No lawful security question source is cleared, so `topic-security` stays below its 8-question guard until one is found |

Rejected for now, with evidence: PHP (39), Ruby (52) and Scala (34) have only
Free Programming Books book URLs. One listing type cannot pass the best-page
3-type guard and no question source exists for a language page. iOS and
Android stay inside `mobile-engineer`. Data analyst, testing and API-design
facets lack enough cleared sources. The `security` topic maps to no practice
mode until a reviewed question set exists. No question pattern was added.

Value fields (all optional; absent or null means "not reviewed", never a
default):

- Listing editorial: per-locale `prerequisites` (1 to 4 items, counted in the
  2,000-character limit and indexed in `editorial_search`) and reviewer-facing
  `brevityReason` for a note kept short because the resource is narrow. Purpose,
  audience level, coverage, study advice, limitations, access and the evidence
  map already existed. Earlier records keep their hashes because unset keys
  are omitted, not stored as null.
- Roadmap nodes: `learning_outcome` (10 to 500 characters) and `effort_hours`
  (1 to 400, advice) columns, carried by the editor schema, the reviewed seed
  definitions, the audited editor (an omitted field keeps the stored value,
  `null` clears it), seed apply, `adminRoadmap` and `roadmapBySlug`. Derived
  roadmaps keep both null.
- Company interview stages: optional `sourceUrl` and `sourcePublishedAt` per
  round. `scripts/seed-prepkit-company-policies.mjs` fills them from the
  register row behind each stage. A date without a URL is rejected.
- Directory page copy: optional per-locale `listingReasons`, keyed by selected
  listing slug only.

Migration `0028_prepkit_3x_value_fields` adds the node columns with
`prepkit_roadmap_nodes_value_check` and replaces
`prepkit_listings_editorial_check` with a stricter form:
version 1, a bound 64-hex source hash, an ISO review time, a known format,
a levels array, all eight locale copies with a non-empty summary, 1 to 24
evidence rows and 1 to 4,000 characters of search text. Prose rules stay in
zod. On a restored production clone the 259 stored editorials passed, the
upgrade left them byte-identical, and restoring the pre-migration dump
returned the 0027 schema.

Seed manifests now hold the 2,500-listing ceiling plus questions, companies
and roadmaps (`SEED_MANIFEST_MAX_RECORDS` 3,500, editorial entries 2,500).

Page candidates: `pnpm seed:prepkit coverage` first regenerates
`launch-pages.json` with `scripts/prepkit-seed/page-candidates.ts`. Every
category, topic, language and role yields its single-facet candidates; every
specialist role and every language gets the five category pairs (behavioral is
not paired with a language, and the generic `software-engineer` role is not
paired at all); role and topic, role and language, and language and topic
pairs appear only when a reviewed listing carries both; companies come from
the reviewed policy register and reviewed company records. Historical ids,
names, minimums and order are kept, with aliases such as `role-frontend` and
`language-cpp`. Coverage counts a record for a candidate when its evidence
names the page or it carries every candidate facet. `launchEligible` is now
computed with `DIRECTORY_GUARD`, the thresholds `loadPage` uses at runtime;
role pages count only reviewed roadmaps passed with `--roadmaps=<file>`. An
eligible candidate still needs approved eight-locale page editorial.

## Member support aggregate

Support owns PrepKit tickets, member/staff messages, immutable
request-replay evidence, outbound delivery intent, and verified inbound receipts.
Member reads and writes are scoped to the session owner and conceal foreign
requests with 404. Accounts with the `moderator` or `admin` role answer by email,
and only when the sender is authenticated. A message from an unknown or
unauthenticated sender opens a separate request that no member can read. Messages
are plain text. See `docs/support.md` for operations.

### Forward Deployed Engineering subject area

Taxonomy fixture `2026-12-11.1` appends role `forward-deployed-engineer` (12 roles)
and topic `forward-deployed-engineering` (36 topics) and changes no existing ID,
slug or sort order. Licensing fixture `2026-12-11.1` appends nine `LINK_ONLY`
sources (`non-redistributable`, `manual-only`) for the FDE reading list:
`elevenlabs-blog`, `a16z-essays`, `ai-engineer-talks` and the employer job-post
boards `palantir-job-posts`, `openai-job-posts`, `anthropic-job-posts`,
`scale-ai-job-posts`, `glean-job-posts`, `cohere-job-posts`.
`REGISTRY_SEED_VERSION` is `2026-12-11.1+2026-12-11.1`.

- Practice modes: `ROLE_PRACTICE_MODE["forward-deployed-engineer"]` is
  `technical`; `QUESTION_MODE_BY_TOPIC["forward-deployed-engineering"]` is
  `system_design`, so the FDE roadmap's practice link opens the system-design
  interviewer with `role=forward-deployed-engineer`. The practice wizard offers an
  `fde` role chip (`prepkit.practice.wizard.roles.fde`).
- Roadmap: `forward-deployed-engineer-interview-prep` (revision 1, `origin:
  "original"`, 39 nodes, 29 steps, 99 listing targets) with 89 step practice
  questions in `roadmap-practice.json`.
- Original questions: 96 PrepKit-written questions with `roleIds[0] =
  "forward-deployed-engineer"` (63 on the FDE topic, the rest on sql, behavioral,
  databases, security, llm, rag, agentic-systems and the python and sql
  languages). The reviewed competency map is
  `data/prepkit-seed/fde-question-competencies.json` (internal, not rendered).
- Reading list: `pnpm seed:prepkit link-only-listings[-dry-run]`
  (`scripts/prepkit-seed/link-only-listings.ts`) writes the reviewed
  `data/prepkit-seed/fde-link-only-listings.json` through the audited listing
  writer as an admin actor (`PREPKIT_SEED_ACTOR_ID`). Each entry is a
  reviewer-written title, the canonical URL and a PrepKit-written description
  of the kind of document (500 characters at most), `contentMode: "original"`,
  `acquisitionMethod: "manual"`, no content or license hash. Entries are
  reference-only (`isReferenceOnlyListing`): no notes, no sitemap, IndexNow or
  feed entry, a `utility` detail page, never in `approved.json`. A second run
  reports every entry `unchanged`.
- Company register: nine agent-reviewed FDE posting rows (`allowsAI: "unknown"`,
  `evidenceStatus: "unverified"`, staleness window 0) for Palantir (two),
  OpenAI, Anthropic, Scale AI, Ramp, Cohere, ElevenLabs and Glean, with passages
  in `data/prepkit-seed/fde-employer-evidence.json`. They sit beside, not over,
  the earlier rows; superseding needs a named human approver. A row that is silent on AI
  use (`unknown`, `unverified`) never overrules a verified stated rule in the
  company aggregate (`scripts/seed-prepkit-company-policies.mjs`, `7cb50b85`).
- Guide pages: role `forward-deployed-engineer` (route
  `/roadmaps/forward-deployed-engineer`; the roadmap slug redirects there) and
  topic `forward-deployed-engineering` in `directory-pages.json`, linked from
  backend, data-engineer, ml-engineer, best sql, system-design,
  sql-for-software-engineers and behavioral-for-software-engineers. 23 of their
  listings carry the FDE role or topic through reviewed overrides in
  `listing-tag-overrides.json` (field backfill review hash `6b78c18c…`).
- Roadmap search (`roadmapSearchPlan`): besides the literal rule (every term
  in title, description, role or topic), a query that names a recognized
  subject from `search-synonyms.ts` also matches roadmaps on that subject's
  topic when its other terms occur. "FDE" and the variant titles find the FDE
  roadmap this way.
- License texts: a guide page's "License texts" section also carries the
  notices of the listings its roadmap steps link
  (`roadmapListingNoticeSources`), not only those of its separate list.

## Switchable features

Four switchable features, each off unless its environment switch is `"true"`
(`PREPKIT_FEATURE_TARGETED_PREP`, `_WEAKNESS_LOOP`, `_CHANGE_ALERTS`, `_AI_ROUNDS`;
`featureFlags()` in `src/lib/prepkit/features.ts`). A switched-off feature has no entry point,
and its procedures answer `NOT_FOUND` (`featureProcedure`). No
model is called on a server: every model call runs in the browser through
`src/lib/prepkit/interview-browser.ts` with the member's key, on the accepted-message ledger
(`interview.prepare` → provider → `complete`, or `release` on failure). Structured replies use
`generateStructured`, which accepts a fenced reply and asks once more when a reply is unusable.

### Sessions, question plans and rubric registry

`prepkit_interview_sessions` gains `kind` (`mock`, `job`, `drill`, `ai_round`), `question_plan`
(`questionPlan`: ordered items with source and optional dimension), `rubric` (core dimensions plus
extensions and job-scoped dimensions), `prompt_version`, `parent_session_id`,
`original_question_id` and `job_id`. Rubric v2 (`src/lib/prepkit/rubric.ts`): core
`correctness`, `communication`, `tradeoffs`, `ai_fluency`; extension `ai_engineering`
(`evaluation_thinking`, `cost_latency`, added for AI-engineering questions); AI-round dimensions
`problem_framing`, `direction_quality`, `verification`, `code_judgment`, `round_communication`;
job dimensions `job_1`–`job_3` named by the job's plan. Every assessed score needs evidence that is
an exact substring of the member's own text, otherwise the server stores `not_assessed`.
`prepkit_rubric_scores` holds one row per graded dimension (scope `core`, `extension`, `round`,
`job`) and is the source of the skill profile (weak: at least 3 assessed scores with a mean of the
last 3 at most 2.5; round and job dimensions shown separately). Deleting a session cascades to its
rubric rows and drills.

### Jobs (targeted preparation)

`prepkit_jobs`: one job a member prepares for. The browser strips obvious contact details from a
résumé, the member's model writes the role brief, and the job is stored only after the consent
step (`consent_version`); the résumé text is never stored, quoted résumé lines only when the
member chooses `includeResumeLines`. A job holds the post, brief, question set, gap plan, optional
interview date and round type. Rounds are `job` sessions linked by `job_id`; the gap plan pairs
gaps with deterministic next steps; the dated plan is computed from the interview date. Deleting a
job keeps its sessions (job reference cleared). Ownership: every procedure scopes by
`ctx.session.user.id`; a foreign id is `NOT_FOUND`.

### Drills

`prepkit_drills` (origin `report` or `topic`, state `open` or `retired`, `step` 0–5, due day)
and `prepkit_drill_attempts` (status `pending` until graded, then `assessed` or `not_assessed`). A report score of 2 or lower makes a drill (template: the question,
the member's quote, the tips). Scheduler `nextDrillSchedule`: intervals 1, 3, 7, 14, 30 days; a pass
moves up a step and retires after the last; 2 or lower returns to step 1 due tomorrow;
`not_assessed` keeps the step, due tomorrow; `compressDue` pulls dates before an interview day.
The member's daily cap (`drill_daily_cap`, 1–10, default 5) limits the queue. Topic drills add up to
five drills from approved AI-engineering questions.

### Company changes and notifications

`prepkit_company_changes` records AI-policy field changes (`allowsAI`, `verificationStatus`,
`policySourceUrl`, `sourcePublishedAt`) with origin `admin`, `seed` or `backfill`, status `draft`
or `published`, and an idempotent change key. Both policy write paths (`writeEditorial`, policy seed)
create drafts; `publishChanges` publishes them for an admin actor (audit aggregate
`company_change`). It has no page or command, so an operator calls it from a script. History is public per
company on `/companies/ai-policies`, site-wide at `/companies/ai-policies/changes` and its Atom feed;
there are no per-company policy pages. Saving a company is watching it: the member sees an in-app
notice (`policy_changes_seen_at`) and may choose each change or a weekly digest by email.

`prepkit_notification_deliveries` is the delivery ledger: unique `(user, category, item_key)`,
status `claimed`, `sent`, `failed`, `seen`, at most 10 attempts. Categories: `drill_reminder`
(`drill:<day>`), `policy_alert` (`changes:<epoch ms>`, 15-minute settle), `policy_digest`
(`digest:<iso week>`), `lifecycle` (`first-report`, once per member). Every category is
off until the member opts in (`prepkit_member_preferences` consent timestamps). The job
(`scripts/prepkit-notifications.ts`) sends only with `PREPKIT_NOTIFICATIONS_SEND=true`; otherwise it
reports what it would send. Emails carry no interview text, no tracking pixel and no per-recipient
link identifier beyond the signed unsubscribe token; unsubscribe works without sign-in.

### AI-allowed rounds

`prepkit_scenarios`: PrepKit-written scenarios (contract `scenario` in
`src/lib/prepkit/scenarios.ts`; mode `review` or `direct_verify`; status `draft`, `approved`,
`retired`; imported from `data/prepkit-seed/scenarios/` by slug and content hash).
`prepkit_scenario_attempts`: one attempt per member and request id, linked to an `ai_round`
session. Review: findings are stored once and are immutable; only then does the server release the
answer key; findings pair with defects by deterministic line-range overlap and one structured judge
call scores the explanations; the server checks the pairs and the quotes. Direct-and-verify: the
browser receives the simulated assistant's prompt (scripted flaws included) and runs up to three
phases on the ledger. Every member can run every scenario. Own attempts are
readable and exported.

### State machines and ownership

Jobs: draft brief (browser only) → consented job → rounds → gap plan → dated plan. Drills: open →
(attempt pending → assessed or not_assessed) → open at the next step or retired. Company changes: draft →
published. Deliveries: claimed → sent | failed (retry while attempts remain) | seen. Scenario
attempts: started → findings stored (immutable) → graded. Every new id-taking procedure rechecks
ownership and answers `NOT_FOUND` for another member's id; retries with the same request id return
the same record.

## Path picker, starter tracks and flashcards

Three original PrepKit features, built clean-room from PrepKit's own reviewed
data only (roadmap definitions, PrepKit-written questions, role pages). No
content, ordering or UI comes from the permanently link-only roadmap source.

### Starter tracks

- Data: `data/prepkit-seed/roadmap-starter.json` (`{ version: 1, reviewedAt,
  roadmaps: [{ slug, steps: [stepKey] }] }`), contract and database-free
  validator in `src/lib/prepkit/roadmap-starter.ts`. Each listed roadmap is
  `origin: "original"`, lists 3 to 8 unique steps (a node with a parent and no
  children) in full-path order, each with at least 2 targets and no weak
  support note, and the starter hours are at most half of the roadmap's step
  hours. The validator also refuses any roadmap or role-page slug `start`.
  Derived and ingestion-created roadmaps never get a starter subset: a
  selected subset of licensed material would be a modification.
- Flag: `prepkit_roadmap_nodes.starter boolean not null default false`
  (migration `0041`). Read models: `PublicRoadmapNode.starter` (true only on
  an original roadmap), and `roadmapIndex` rows carry `starterStepCount`,
  `stepEffortHours` and `starterEffortHours` (null when any step lacks an
  estimate).
- Seeder: `scripts/prepkit-seed/roadmap-starter.ts`, commands
  `roadmap-starter-verify` (no database), `roadmap-starter-dry-run` and
  `roadmap-starter`. Admin actor, advisory lock, one transaction; nodes
  resolved with `matchStoredNodes`; the flag is set on the listed steps and
  cleared on the other nodes of listed roadmaps; unlisted roadmaps are never
  touched; a missing roadmap or drifted tree is skipped and reported; a stored
  derived row or non-step is refused. Each change writes an
  `editorial_audit_events` row (aggregate `roadmap_starter`, so the
  definition seed never reads it as an editor edit) and touches
  `roadmaps.updated_at` for cache keys; a replay is `unchanged` with no row.
- UI: a server-rendered "Starter step" badge and a "Starter path / Full path"
  native radio group inside the progress provider. The step list, step nav,
  mobile sheet, hero chips and hero action follow the active set; steps the
  member completed stay visible on the starter path. The choice is component
  state only (no query parameter, no new URL); canonicals, sitemaps and
  hreflang are unchanged. Progress is shared: the same node ids and the same
  `roadmaps.setNodeComplete`.

### Path picker

`/[locale]/roadmaps/start`, a Server Component with a plain GET form (role,
experience `new|some|experienced`, hours per week `3|6|10|15`, focus
`coding|system-design|behavioral|role-skills`). The pure scorer
`src/lib/prepkit/path-picker.ts` reads the roadmap index and returns one
roadmap and up to two alternates that match the role or the focus, with a
reason, a starter-path hint for newcomers on roadmaps that have one, and
`ceil(hours / hoursPerWeek)` weeks from PrepKit's own step hours (no estimate
when a step lacks one). Deterministic; ties by slug; invalid answers render
the form with an error summary. Links go to the canonical URL (the role page
when one embeds the roadmap). No answer is stored, or logged by PrepKit; the page says that the answers are part of the URL and can
appear in ordinary server access logs. The bare page is public and in the
roadmaps sitemap family; a page with answers is `noindex, follow` with the
canonical on the bare page.

### Flashcard progress

- Page: `/[locale]/questions/practice/flashcards`, approved PrepKit-written
  questions only (catalog `prepkit_questions` records are never cards), the
  practice index filters, 30 cards per deck in the index order, `page` for the
  next deck. The first card's front is server HTML. Order on the client:
  "Review again" cards, unseen cards, then "Got it" cards. Marks are the
  member's self-assessment, never a measurement or a hiring prediction.
- Table `prepkit_flashcard_progress`: `(user_id, question_id)` primary key,
  both foreign keys `on delete cascade`, `status in ('known','review')`,
  `review_count >= 0`, `version`, `updated_at`, and `last_request_id` (the
  random id of the last accepted mark, used only to make a retry a no-op).
  No question text, answer or personal data.
- Procedures (`flashcards.*`, session only):
  `progress` (up to 60 slugs, the caller's rows), `mark` (rate limited
  `prepkit.flashcards.write`; slug, status, expected version, request id;
  version conflict is a translated `CONFLICT`; the same request id again is a
  no-op), `mergeGuest` (request id and up to 500 entries; replay through
  `prepkit_member_retention_audit_events` type `flashcard_merge`; per card the
  newer `updatedAt` wins, a future time is clamped to the server's; unknown or
  unapproved slugs are skipped and counted; one transaction).
- Guest store: `src/lib/prepkit/flashcard-guest.ts`, localStorage key
  `prepkit:flashcards:v1`, versioned payload of at most 500 entries
  (slug, status, count, time). A malformed or unknown payload is read as empty
  and never sent; secret-shaped content is refused; a change event keeps open
  views in sync; the store is cleared only after a successful merge.
- Account: `exportAccountData` includes `flashcards` (question slug, status,
  count, time); `deleteAccount` removes the rows by cascade. The privacy
  policy lists flashcard marks with favorites and roadmap progress.

## Guide me walkthroughs and help pages

Nine live guides (`LIVE_GUIDE_IDS` in `src/lib/prepkit/guide/ids.ts`): find,
save, track a roadmap step, choose a path, start a practice session, export or
delete data, submit, flashcards and (only while
`PREPKIT_FEATURE_TARGETED_PREP` is on) add a job. A help-only topic,
`let-the-app-guide-you`, has a page but no live guide.

- Data: `prepkit_member_preferences.guide_launcher` (default true) and
  `guides_completed` (text[], append-only, deduplicated; migration 0047).
  `guide.preferences`, `guide.setLauncher` and `guide.complete` are member
  procedures scoped to the session user; `complete` accepts only
  `LIVE_GUIDE_IDS` and is idempotent.
- Runtime: the mount and launcher are the only eager pieces; host, catalogue,
  words and guide files load lazily, and guide text comes from the static
  `/api/prepkit/guide-words/<locale>` route. Browser
  storage is `localStorage` keys `prepkit:guide:<memberId>:run|stopped|prefs`
  (position and progress only). Commit steps advance only through `guideDid()`
  calls on existing success paths. Guides never fill or focus the provider-key
  field, and stop before destructive confirms.
- Overlays (sheet, dropdown, dialogs, command palette) ignore presses on
  `[data-guide-layer]`. Tokens `--z-guide` and `--z-guide-card`.
- Help pages: `/<locale>/help` and `/<locale>/help/<slug>` (server-rendered,
  metadata, canonical, hreflang, BreadcrumbList JSON-LD, sitemap entries, no
  screenshots). A public-page guide links to `/member?guide=<id>`.
