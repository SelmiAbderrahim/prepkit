# PrepKit public directory

How the public directory pages are selected, guarded, linked and rendered.

## Routes and keyword intent

| Family | URL | Intent | Required approved records |
| --- | --- | --- | --- |
| Best resources | `/<locale>/best/<slug>` | Best subject interview resources; commercial investigation | 8 listings, 3 types, 3 distinct publishers |
| Role roadmap | `/<locale>/roadmaps/<slug>` | Role roadmap; informational | 1 permissible roadmap, 8 nodes, 5 listings |
| Topic questions | `/<locale>/topics/<slug>` | Topic interview questions; informational | 8 question references, 3 listings |
| Company | `/<locale>/companies/<slug>` | Company process and questions, including the merged Google intent | 1 process, 5 associated questions, 3 listings, explicit dated policy state |
| Language | `/<locale>/languages/<slug>` | Language interview preparation; informational | 8 question references, 5 listings |

The candidate registry is `data/prepkit-seed/launch-pages.json` (see "Launch eligibility" below). Synthetic
verification records never establish coverage.

`/browse` composes the server search form, instant result leaf, category links,
latest approved listing cards, and qualifying editorial links. Category and type
indexes are `/categories/<slug>` and `/types/<slug>`. Search uses `/search?q=...`
with single-value type, category, topic, role, company, difficulty, price and
programming-language filters. These utilities are `noindex,follow`; navigation
preserves filters in query parameters and drops a cursor when filters change.
Company filtering uses the latest explicit `launchPages` seed association and
an approved company, never a guessed keyword match.

## Launch eligibility

`pnpm seed:prepkit coverage --prepared` regenerates the candidates and computes
launch eligibility from every prepared artifact: the reviewed listing manifest
(`approved.json`), reviewed roadmap definitions, prepared-public question
references (approved baseline or owner decision only) and reviewed company
process rows (register plus revisions). The thresholds are the
unchanged `DIRECTORY_GUARD` values, evaluated by `runtimeGuardFailures` in the
same order as the public reader. A question counts toward a language or company
page only when its own reviewed record names that language or company.
`coverage.json` records per-family `eligibility` (candidates, eligible, and how
many candidates fail each requirement).

`coverage.json` holds the current counts. Eligible pages with approved editorial
in eight languages are in `data/prepkit-seed/directory-pages.json`.

Candidate id to URL: the slug is the id without its family prefix
(`best-coding` to `/best/coding`, `role-frontend` to `/roadmaps/frontend`,
`topic-trees` to `/topics/trees`). The `best-<slug>` study-ordering ids
keep working.

### Publication path

Pages are approved only through `pnpm seed:prepkit directory-pages-import`
(`directory-pages-dry-run` rolls back). It re-reads every selected listing,
question, roadmap and company through the public approved-only readers, applies
the shared `directoryGuardFailures` (the same function `loadPage` uses) and
aborts the whole run before any write if one page fails. Each approval or
revision appends a `prepkit_editorial_audit_events` row with aggregate
`directory_page`, keyed by page and editorial hash, so a replay is a no-op.
Direct SQL approval is not a supported path.

## Hubs, internal links and crawl depth

| Hub | URL | Lists |
| --- | --- | --- |
| Best resources | `/<locale>/best` | approved `best` pages |
| Role roadmaps | `/<locale>/roadmaps` | approved roadmaps, each linked to the role page that embeds it |
| Topics | `/<locale>/topics` | approved `topic` pages |
| Companies | `/<locale>/companies` | approved `company` pages |
| Languages | `/<locale>/languages` | approved `language` pages |

A hub reads the same guarded `directoryIndex`. An empty hub renders an empty
state, is `noindex, follow` and stays out of the sitemap, llms.txt and the HTML
sitemap. Each directory page's breadcrumb is PrepKit, then its hub, then the
page, and it links back to the hub. The public footer links the HTML sitemap
(`/sitemap`), which lists every hub and approved page, so every approved page
is at most two clicks from home (home, HTML sitemap, page) and three through a
hub. The header links `/roadmaps`.

Contextual links: listing and question detail pages show "PrepKit guides that
include this", taken from the approved pages' reviewed selections (never a
guessed topic match). Directory pages link their selected listings and
questions, related pages from reviewed editorial (`related`), and their hub.
Reviewed study links continue to connect listings, questions,
roadmap nodes and companies. Search, category, type and filter permutations
stay `noindex, follow` with the `/browse` canonical, so faceted navigation adds
no indexable URLs.

A page may select up to 100 listings. The first 24 render as full cards with
their one-line reason; the remainder render as an ordered list of detail links,
which bounds the HTML payload.

## Sitemap, feed and AI discovery policy

- Sitemaps list only guard-passing approved pages and non-empty hubs. `lastmod`
  is the latest of the editorial record and every selected record; a hub's
  `lastmod` is its newest page. Each URL carries reciprocal hreflang for the
  eight locales plus `x-default`.
- IndexNow (`scripts/prepkit-indexnow.ts`) diffs the sitemap inventory, so new
  pages and hubs are submitted after publication without a separate list.
- The localized RSS feed (`/<locale>/feed.xml`) includes approved directory
  pages dated by their editorial review, together with newly published
  listings, newest first, capped at 50 items.
- `/llms.txt` lists the non-empty hubs and every approved page with its title
  and description. It states no counts.

## Editorial projection and guard

`prepkit_directory_pages` stores an original editorial projection, separate
from the owning listing, question, roadmap and company records. It has pending,
approved and retired states. A page names its selected public entity slugs rather than
copying their publication state or licensed bodies.

Every page requires complete `en/es/fr/de/ar/ru/zh/ja` copy: title, description,
a direct answer of 80–700 characters, explanatory sections and at least two
visible FAQs. Original criteria, a review timestamp and explicit related-page
references accompany the copy. Duplicate English lead answers are rejected.
The numerical guard resolves the selected entities through approved-only reads;
a missing record does not count. Missing or malformed copy, insufficient
content, an unpublished page or an invalid roadmap produces no page. Read errors
remain errors and never publish fallback records.

`generateStaticParams` and discovery use this same guard. Page templates keep
the answer immediately after the H1. They render source-language resource and
question titles, roadmap content, dated company policy evidence, related pages
and breadcrumbs without requiring membership. Question bodies are never copied
into these templates. Company permission becomes unknown when evidence is stale
or unverified; the recruiter-confirmation notice is always public.

## Rights and structured data

Link-only resources render title and destination without their descriptions.
Every derived listing carries source, creator, license, source version, sync date,
modification statement and its complete supplied notice. Native `details` keeps
long notices accessible in raw HTML without JavaScript. CC BY-SA content has a
separate labeled article or roadmap section with a ShareAlike notice. Source
text is not translated silently.

JSON-LD uses typed builders and `JsonLd`: BreadcrumbList for hierarchy,
FAQPage matching the visible FAQs, ItemList matching the visible ordered
resources and Course only for course listings. No job posting exists in the
current schema, so job boards never receive JobPosting markup. No ratings,
offers, policy permissions or third-party content licenses are invented.

## Discovery and caching

`/directory-sitemap.xml` is the database-backed PrepKit sitemap, with entries
and reciprocal hreflang for all eight locales plus x-default. It includes only
qualified page families and the browse hub.  Robots advertises it, allows GPTBot, OAI-SearchBot, ClaudeBot,
PerplexityBot and Google-Extended, and disallows API, member and account
flows. Authentication and private-page metadata remain the actual access boundary.

`/llms.txt` follows the Markdown title, summary and H2 link-list format in the
[llms.txt proposal](https://llmstxt.org/). It links qualified pages and identifies
source classifications, license links and verified source versions. It neither
embeds licensed bodies nor grants rights to linked works.

Page data uses a 60-second cache and tag `prepkit:directory`.
`invalidateDirectoryPages` is the post-commit Next mutation hook. A database
revision fingerprint also changes cache keys for listing publication, question
and company versions, roadmap timestamps and editorial changes, including CLI
writes that cannot invoke Next's request-context API. Discovery responses run
on every request; their page data retains the revision-keyed cache. A withdrawal
cannot linger in a cached sitemap or AI map. Dates are serialized explicitly so
cache hits preserve the rendering contract. Canonicals, hreflang, sitemaps and
OG URLs derive from `siteConfig.url`.

Public social metadata identifies PrepKit and the current locale, with the other
seven locales listed as alternatives. Family pages retain that shared metadata
when selecting their own guarded, localized OG image.

## Performance and verification

Search suggestions, theme/locale controls and mobile sheets use small client leaves.
The form and results remain server-rendered. The browse feed renders with the server page;
Next continues to stream its response without a whole-feed skeleton replacement.
Existing next/font layout loading remains in use; templates introduce
no unlicensed remote imagery. Dynamic OG images use page-specific localized copy.

The budgets are in `lighthouserc.json` and `lighthouserc.mobile.cjs`: LCP 2.5
seconds, CLS 0.1 and TBT 200 milliseconds. Run `pnpm lhci` on an idle machine.

The public layout validates the path before its own loading boundary, so an
unknown page is a real 404 and not a streamed soft 404. The locale root sends
only the namespaces that Client Components use to the browser. Family image
handlers use explicit `/og` URLs.

Family labels and the answer interpolation template have eight-locale catalog
parity. The answer template deliberately preserves the reviewed database answer
without generic filler or changing its factual claims.

The browse and five family pages use `(prepkit)/(directory)`, a sibling
route group that reuses the public shell and boundaries without its full-page
loading fallback. This keeps the heading and answer in the initial visible
server document; the browse feed renders with the page.

The dynamic public header renders its locale and sign-in controls together,
without separate streaming placeholders. Instant suggestions show featured and
sponsored labels and supplied sponsorship disclosures. CC BY-SA question
references carry the same explicit share-alike notice as resource cards and
roadmap sections.

Search, category and type routes share the directory rendering boundary; the
account group's full-page loading state does not wrap public directory content.
The reusable browse feed renders the localized empty-catalog state when there
are no approved resources. Empty category and related-page navigation is
omitted. Sitemap lastmod includes changes to the selected listings, questions,
roadmap and company as well as the editorial page record.

Resource and question rows use `content-visibility: auto` with intrinsic size
estimates so the browser can defer offscreen layout. This affects rendering
work only: full content remains in the server HTML, with links, attribution,
keyboard focus and browser find available as rows enter the viewport.

The root layout defines the `next/font` variable on `html` so the `:root`
font tokens can resolve it. Inter retains its metric-adjusted fallback; the
platform system font handles unsupported scripts. Font tokens must remain
nonempty across locale and theme changes.

The directory uses a system font for body text and the next/font face for H1/H2
headings. Long resource lists therefore avoid shaping all body text with the
webfont. The public query client is scoped to suggestions and loads only after
typing at least two characters. A failed code download shows a localized retry
beside the still-usable GET form. The shared theme provider preserves the CSP
nonce.

Directory clients receive only the shared controls, account/search/directory
strings, boundary notices and listing labels they consume. Server
translations still load all eight complete catalogs. Directory content links
disable speculative Next.js prefetch while retaining ordinary crawlable anchors
and client navigation.

Next's bundled React renderer carries a locked upstream hydration replay
backport, documented in `patches/README.md`. It restores the hydration cursor
when a Flight child resolves during a concurrent yield; it does not suppress
mismatch checks, defer server content or alter the directory's native forms.

Within a React server render, metadata, guards and discovery share one database
revision fingerprint. Route handlers pass one fingerprint to all index readers.
A new request reads it again, so publication changes do not wait for a
request-local cache to expire. The directory index resolves
qualified pages in batches of at most eight, preserving row order and failing
on read errors. The shared theme provider retains its nonce-bearing pre-paint
script, transition suppression and existing reduced-motion rules.

Public client controls import URL validation and locale/search URL builders from
`src/lib/prepkit/navigation.ts`. Keep taxonomy, source-license registries and role
navigation in the server-side shell graph; the compatibility exports in
`shell.ts` preserve existing callers without making that broad module a client
dependency.

The root translation provider and public theme toggle have dedicated client
entries. `LocaleMessages` resolves next-intl's request clock and time
zone on the server; the client wrapper receives those defaults with the locale
and catalog. The theme wrapper retains the existing control and nonce-bearing
provider.
