# Writing original practice questions

PrepKit contributors write these questions. They exist so topic and language guide
pages, the question bank and the practice interviewer have real material to work
with, even where no licensed source can supply verified question references.

## Contract

- Schema: `src/lib/prepkit/original-questions.ts` (`originalQuestionFile`).
- Files: one JSON file per authoring batch in
  `data/prepkit-seed/original-questions/<batch>.json`, with
  `{ "version": 1, "batch": "<batch>", "questions": [...] }`. Write in chunks
  if needed: for example, `lang-python.json` and `lang-python-2.json`.
- Validate after every file write:
  `pnpm -s seed:prepkit original-questions-validate`. A file only counts when
  the validator exits 0 with `problems: []`. Slugs, English titles and English
  prompts must be unique across all files.
- Set `reviewedAt` to the UTC time of authoring, for example `2026-12-10T00:00:00.000Z`.

## Required content in every question

Each question carries all eight locales: `en, es, fr, de, ar, ru, zh, ja`.
Every locale has:

| Field | Count | What it is |
|---|---|---|
| `title` | 1 | A specific title, not a generic one. |
| `prompt` | 1 | The question as an interviewer would put it, with enough context to answer. No solution in the prompt. |
| `hints` | 2–4 | Progressive nudges, least revealing first. |
| `goodAnswerOutline` | 3–6 | The points a strong answer covers. Concrete and technically correct, not a scripted answer. |
| `pitfalls` | 2–4 | Real mistakes candidates make on this question. |
| `followUps` | 1–3 | Natural next questions an interviewer might ask. |

`snippet` is optional and stays the same in every locale: PrepKit-written code
shown with the prompt, at most 1,500 characters, `null` when unused. Comments
inside it stay English.

## Rules (non-negotiable)

1. **Original wording and original problems.** Never copy, paraphrase or
   lightly reword LeetCode, NeetCode, HackerRank, Grind 75, Blind 75,
   tech-interview-handbook, books or any other source. A classic concept
   ("explain closures", "design a URL shortener") is fine. The wording, the
   scenario, the hints and the outline must be your own.
2. **No company attribution.** Never say or imply that a company asks a
   question. No "Google-style", no "asked at FAANG". Companies are never linked.
3. **Honest and correct.** Every technical claim must be accurate as of 2026.
   Where behavior differs by version (for example, Python's free-threaded
   builds or Java virtual threads), name the version. No promises about
   interview outcomes.
4. **Behavioral questions** coach structure and reflection (STAR or similar).
   Never coach anyone to invent stories. The outline describes what evidence a
   strong answer shows.
5. **Translations read naturally** in each language; do not translate word for
   word. Follow `quality/translation-glossary.md`. Product, language,
   framework, protocol and API names keep their official spelling. Code
   identifiers inside prose stay as-is. Arabic prose is RTL text; code
   identifiers inside it are fine as-is.
6. **Plain writing.** Edit the English before translating: no filler, no
   "delve/crucial/robust/seamless", no rule-of-three padding, short direct
   sentences.
7. **Difficulty** is PrepKit's own estimate: `easy`, `medium` or `hard`. Mix all
   three within a batch.
8. **Taxonomy ids** must come from `src/lib/prepkit/fixtures/taxonomy.json`:
   `topicId`, `roleIds`, `languageId`, and `patternId` (or `null`).
9. **Slugs** are short and descriptive, like `go-channel-deadlock-diagnosis`.
   Prefix language questions with the language id.

## Kinds

| Kind | Use for |
|---|---|
| `language` | Language-specific semantics, runtime, tooling and idioms. `languageId` is required. |
| `concept` | Explaining a CS or engineering concept. |
| `coding` | A small original coding task. The outline gives the approach and complexity, not full code. |
| `system_design` | Design prompts. The outline covers requirements, API, data model, scaling, trade-offs and failure modes. |
| `behavioral` | Competency prompts. The topic is `behavioral`. |

## Behavioral competencies

- Experience and motivation
- STAR structure
- Collaboration
- Conflict
- Ownership
- Leadership and influence
- Failure and learning
- Feedback
- Ambiguity and prioritization
- Communication
- Impact and judgment
- Integrity and inclusion
