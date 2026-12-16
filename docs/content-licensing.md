# Content licensing

PrepKit's AGPL-3.0 licence covers the code. Third-party content keeps its own
licence and is never relicensed. This page is the rule for what PrepKit may
store, how it is credited, and how a source is added.

The machine-readable registry is
`src/lib/prepkit/fixtures/licensing.json`. Pinned commits for automated sources
are in `src/lib/prepkit/ingestion.ts`. If this page and the registry disagree,
stop and fix the disagreement before importing anything.

## Four ingestion classes

| Class | What PrepKit may store |
| --- | --- |
| `EMBED-WITH-ATTRIBUTION` | Approved, repository-owned paths and fields only. Licence text, notices, authorship and change notes are kept. |
| `SHARE-ALIKE-SECTION` | Same, but only inside a separately labelled public section that is itself offered under CC BY-SA 4.0. Never mixed into general content. |
| `LINK-ONLY` | A title and description written by PrepKit, plus the canonical URL. No text, images, ordering, taxonomy or solutions. |
| `UNVERIFIED-BLOCKED` | Nothing derived. The importer refuses it. A hand-entered title and URL is the most that may exist. |

A source without a current decision is blocked. Unknown rights fail closed.

## Link-only sources

roadmap.sh (and `kamranahmedse/developer-roadmap`) and NeetCode.io are
permanently link-only, even if their terms change later. Do not scrape or
import either one. A separately licensed repository that mentions NeetCode does
not grant rights to NeetCode.io content or ordering.

LeetCode problem pages are also link-only. PrepKit stores the problem title,
topic or pattern, difficulty and the outbound URL. It never stores statements,
examples, test cases, editorials or images.

A repository licence covers only what its contributors own. Linked books,
videos, courses and articles stay external and are separate works.

## Record rules

Every derived record has non-null `sourceRepo`, `sourceCommit` (full SHA),
`license` and `lastSynced` (UTC). It also keeps the source path or URL, the
attribution party, a licence snapshot or hash, the acquisition method, a
content hash and a note of what was changed.

## Attribution rules

- Every page that shows derived material shows its source and licence. The
  notice is in the server-rendered HTML and works without JavaScript.
- Credit names the work, the author, the source URL, the licence and its URL,
  and any changes. Say "no changes" only when that is true.
- MIT sources keep the full copyright and permission notice.
- CC BY and CC BY-SA sources link the licence and describe modifications.
- Share-alike pages repeat the CC BY-SA notice next to the content.
- Attribution, licence notices and public licensed content are never placed
  behind payment or sign-in.
- Licence names and attribution values come from the registry. They are not
  translated. Source text stays in its original language; the interface around
  it is localized.
- Never imply that a source or author endorses PrepKit.

## Acquisition rules

- Read repositories through Git, the GitHub API or immutable raw URLs at a
  pinned commit. Never scrape a rendered website for ingestion.
- The licence file is checked on every sync. A missing, moved or changed
  licence stops the sync for that source.
- Field and path allowlists are enforced. A repository-wide licence does not
  override a contrary notice in a single file.
- Takedown and correction jobs must be able to find every derived record by
  source repository and commit.

## Adding a source

1. Read the licence file at one specific commit. Record the commit SHA, the
   licence path and its SHA-256.
2. Check who owns the material. Exclude files with their own notice and
   anything copied from a third party.
3. Pick one class from the table above. If you are unsure, it is
   `UNVERIFIED-BLOCKED`.
4. Add the entry to `src/lib/prepkit/fixtures/licensing.json` with the class,
   the commit and a note that states the allowed paths and fields.
5. For an automated source, add it to `INGESTION_SOURCES` in
   `src/lib/prepkit/ingestion.ts` with a path allowlist and a parser, then
   record fixtures with
   `pnpm ingest:prepkit --record=quality/ingestion-recordings --record-limit=6`.
6. Run `pnpm ingest:prepkit:dry-run` and the tests. Both work offline against
   the recordings. The dry run needs an empty database named `prepkit_ingest`
   with the migrations, `pnpm db:seed:prepkit` and
   `pnpm db:seed:prepkit-policies` applied.
7. Regenerate `THIRD_PARTY_NOTICES.md` with `pnpm notices`.

In the pull request, link the licence at the pinned commit and say which fields
are stored. A reviewer must be able to repeat the check.

## Corrections and takedowns

If you own material shown on PrepKit and something is wrong or should be
removed, open a content correction issue or use the report form on the
[legal pages](https://prepkit.dev/en/legal). Include the page URL and the work
concerned.

This page is an operating policy, not legal advice.
