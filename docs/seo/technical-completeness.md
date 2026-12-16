# PrepKit technical SEO

The public discovery inventory is `src/server/prepkit/seo-discovery.ts`.
It consumes approved listings and the existing evidence-qualified directory
reader. It does not publish draft records or relax source rights. Question
references and link-only listings remain `noindex,follow`; there is no real
job-posting aggregate and no JobPosting markup.

## Discovery and index policy

`/sitemap.xml` references `/sitemaps/<type>-<locale>-<page>.xml` and the image
sitemap. Types are pages, listings, companies, questions, roadmaps,
programmatic, and legal. Shards contain at most 40,000 URLs. Empty types stay
empty; question references must not be indexed to fill their shard.
Every page entry carries the same eight-locale plus x-default cluster as its
head. Database-backed entries use their real content update timestamp. Legal
entries use the recorded content-edit date, kept separate from the governing
policy edition date. Static pages without a content
timestamp omit lastmod.

The HTML sitemap links the same public inventory from every footer. Every
indexable page is therefore reachable within two clicks of a locale home.
`/<locale>/feed.xml` publishes approved listing titles and links in a localized
RSS channel, ordered by the first recorded approval event and without copying
resource bodies. Records without an approval timestamp are omitted from the
feed rather than assigned an invented publication date. Listing records have no licensed
image field, so the image sitemap does not invent publisher artwork.

The single-intent allow-list is the evidence-qualified set of friendly URLs in
the five directory families, from the candidate registry and the
approved editorial projection. Search query facets are utilities, not a second
index of those intents. Search, category and type utilities canonicalize to
the browse parent. Filter and sort variants stay out of sitemaps, carry
noindex. Robots blocks private
paths and facet parameters while allowing rendering assets and the approved
AI crawler agents.

The indexable collections currently render their complete curated selections;
none uses pagination. Expiring search cursors remain noindex utilities. Any
future indexable pagination must use self canonicals and crawlable next/previous
links rather than duplicating page-one metadata.

## Status and metadata

Canonicals derive from `NEXT_PUBLIC_APP_URL`. Middleware normalizes case,
trailing slashes and host with permanent redirects, and resolves recorded slug
renames to their final target. Retired listings return 410. Unknown URLs retain
404 and noindex with a search form. The native global-not-found boundary handles
unmatched routes outside the dynamic locale layout. Known route families with
missing records and unknown root files receive a localized error response before
streaming begins. Conditional account redirects keep their
authentication semantics. Never include a 404 or reference-only page in
Lighthouse's indexable URL list.

Metadata and the new sitemap/feed labels have eight-locale catalog parity.
Legal/trust search descriptions are separate from policy body text. About
includes the curation criteria and an explicit notice until maintainer identities
are confirmed. Metadata blocks in the server head for every user agent using
Next's [documented htmlLimitedBots setting](https://nextjs.org/docs/app/api-reference/config/next-config-js/htmlLimitedBots).
Source titles remain in their original language. JSON-LD follows visible
content: Organization/WebSite/SearchAction on the home page, BreadcrumbList
and ItemList for collections, FAQPage for visible questions and answers, Article for original editorial guides, Course
for courses, Book for books and SoftwareApplication for tools. Offers and
reviews are never inferred from a listing type.

`llms.txt` points to the curated directory and rights policies.
`llms-full.txt` contains an explicit allow-list of PrepKit's own introductory
and About copy. It cannot access licensed bodies or member content.

## Search engine setup

Configure `PREPKIT_GOOGLE_SITE_VERIFICATION` and
`PREPKIT_BING_SITE_VERIFICATION` to emit the ownership meta tags. Configure
`PREPKIT_INDEXNOW_KEY` to serve the UTF-8 key at `/indexnow.txt`; an unset key
returns 404. All three names are validated in `src/lib/env.ts` and have empty
placeholders in `.env.example`.

The IndexNow job compares the deployed, guarded sitemap to a durable Redis
snapshot; run it every few minutes. Publication, edits, slug changes and removal
enqueue URLs atomically with the snapshot. It submits at most 500 URLs per run,
retains failures, retries with bounded exponential backoff and uses a distributed
lease. No search-engine request runs inside an editorial write. The job needs
`REDIS_URL`, `PREPKIT_INDEXNOW_KEY` and `NEXT_PUBLIC_APP_URL`. Redis must use
durable storage and a no-eviction policy for this queue. Acknowledgment means
receipt, not indexing or ranking.

```sh
node scripts/run-prepkit-ingestion.mjs scripts/prepkit-indexnow.ts
```

Protocol references: [IndexNow delivery and key-location contract](https://www.indexnow.org/documentation),
[Google sitemap indexes](https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps),
and [Schema.org SoftwareApplication](https://schema.org/SoftwareApplication).

## Regression checks

`src/server/prepkit/seo-discovery*.test.ts`, the tests in `src/lib/seo/` and
`e2e/prepkit-seo.spec.ts` cover metadata, structured data, sitemaps, status codes
and IndexNow delivery. `e2e/prepkit-link-check.spec.ts` follows sitemap and
internal links.
