# Writing guide pages

Guide pages are the five programmatic families: best, role, topic, company and
language. A page publishes only when it passes the thin-page guard **and** has
reviewed editorial in all eight locales. This guide covers writing that
editorial.

## Inputs

- **Candidates.** `pnpm -s seed:prepkit coverage --prepared` reports which
  page ids have enough material. Pick listings from
  `data/prepkit-seed/approved.json`, reference questions from
  `question-references.json` and PrepKit questions from
  `original-questions/`. Listings with a reviewed PrepKit note are in
  `listing-editorial.json` (summary, coverage, limitations). In this guide,
  "the material" means those records and nothing else.
- **Examples.** Published pages are in
  `data/prepkit-seed/directory-pages.json`. Match their depth, tone and shape;
  `topic/graphs` and `best/coding` are good models.
- **Schema.** `directoryCopy` and `directoryEditorial` in
  `src/lib/prepkit/directory-pages.ts`. The guard is
  `directoryGuardFailures` in the same file.
- **Style and terms.** `quality/translation-glossary.md`. Write the English
  first, edit it until it is plain and direct, then translate.

## Output

Add the page to `data/prepkit-seed/directory-pages.json`. Each entry has this
shape:

```json
{
  "family": "topic",
  "slug": "heaps",
  "candidateId": "topic-heaps",
  "editorial": {
    "copies": { "en": {...}, "es": {...}, "fr": {...}, "de": {...},
                "ar": {...}, "ru": {...}, "zh": {...}, "ja": {...} },
    "listingSlugs": [...],
    "questionSlugs": [...],
    "originalQuestionSlugs": [...],
    "roadmapSlug": null,
    "companySlug": null,
    "criteria": "...",
    "reviewedAt": "2026-12-10T12:00:00.000Z",
    "related": [ { "family": "...", "slug": "..." } ]
  }
}
```

`slug` is the candidate id without its family prefix, e.g. `topic-heaps`
becomes `heaps` and `language-cpp` becomes `cpp`.

## Per-locale copy

| Field | Requirement |
|---|---|
| `title` | At most 160 characters. Specific to the page. |
| `description` | 60 to 300 characters; this is the meta description. |
| `answer` | 80 to 700 characters. A direct answer to "how should I prepare for X?" that names the first resource to start with. It must be unique across all pages. |
| `sections` | 3 or 4 sections, each with a heading and a body of at least 80 characters. Include:<br>1. A study path: a suggested order through the selected resources and practice questions.<br>2. Prerequisites and who the page suits.<br>3. "What this page links, and what it leaves out": honest scope, source types, language of sources, and licensing notes where useful.<br>4. Optionally, how to practice: point at the PrepKit practice questions and the hints and outline they include. |
| `faqs` | 3 to 5 FAQs, each grounded in what the page shows. |
| `listingReasons` | One line per selected listing, at most 240 characters, factual, in the existing "Reviewed: ..." style. |

## Selection rules

- **Listings.**
  - Select 7 to 14 listings, ordered as a study path.
  - Meet the family minimum. A best page also needs at least 3 distinct types and 3 distinct publishers; the guard reads the listing publisher, else the attribution party.
  - Prefer listings that have a reviewed note.
- **Best pages.** Never reuse a listing that another best page uses. Best pages carry no questions.
- **Topic pages.**
  - Include the topic's reference `questionSlugs`; up to 16 is fine.
  - Include matching `originalQuestionSlugs` (8 to 12, varied difficulty).
  - The question count (references plus originals) must be at least 8.
- **Language pages.**
  - `questionSlugs` stays `[]`.
  - Include 8 to 10 matching `originalQuestionSlugs`.
  - Select at least 5 listings.
- **`related`.** 2 to 4 pages that are published in `directory-pages.json`.
- **`criteria`.** English, internal, at least 80 characters. Say why these records were chosen. It is not shown publicly.

## Honesty rules (non-negotiable)

- Use only facts visible in the material: title, description, type, publisher and the reviewed note.
- Never invent coverage, counts, rankings, ratings, outcomes or popularity.
- Metadata-only records (Free Programming Books, awesome-lists, and anything without a reviewed note) get factual metadata reasons only: what the title, publisher or type says. Never claim what the content teaches.
- LeetCode references are a title plus a link. Never describe a problem statement or its solution.
- When pointing at PrepKit practice questions, describe them as written by PrepKit and labeled as practice material. They are not questions asked at any company.
- No company names as "asked at". No outcome promises.
- No em or en dashes in any locale. Plain, direct sentences.
- Translate naturally into each locale. Product, repository, language and protocol names keep their official spelling.

## Validate

```bash
pnpm exec vitest run src/lib/prepkit/directory-pages.test.ts
pnpm -s seed:prepkit directory-pages-dry-run
```

The dry run needs a seeded development database (see `docs/self-hosting.md`).
It applies the same guard as the import and writes nothing.
