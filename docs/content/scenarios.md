# Writing AI-allowed round scenarios

A scenario is PrepKit-written practice material for interview rounds where an
AI assistant is allowed: the candidate either reviews code presented as an assistant's output
(review mode) or directs a simulated assistant that plants scripted flaws (direct-and-verify
mode). This guide covers the file format, the review checklist and the publication path.

## Format

One file per scenario, `data/prepkit-seed/scenarios/<slug>.json`, shaped
`{"version": 1, "scenario": {...}}`. The binding contract is `scenario` in
`src/lib/prepkit/scenarios.ts`; `pnpm seed:prepkit scenarios-validate` checks every file.

| Field | Rule |
| --- | --- |
| `slug` | lowercase kebab, the file name; prefix with the language (`ts-`, `py-`, `go-`) |
| `mode` | `review` or `direct_verify` |
| `language` | `typescript`, `javascript`, `python`, `go`, `java` or `sql` |
| `difficulty` | `easy`, `medium`, `hard` |
| `starter` | `true` for the two starters (one per mode), which are listed first |
| `copies` | per locale (all eight): `title` (task only, never a company), `brief` (the task as a candidate reads it) |
| `code` | the assistant's output, at most 6,000 characters; rendered as LTR text, never run |
| `defects` | 1 to 8, ids `d1`, `d2`, ...: 1-based inclusive `lines` range, `type`, `severity`, per-locale `why` (what breaks for whom) and `fixes` (one to three accepted fixes) |
| `verificationPlan` | per locale, 2 to 6 points a strong plan includes, at least one test that fails on the main bug |
| `script` | direct-and-verify only: 1 to 3 phases in order `fix`, `extend`, `optimize`; per-locale `goal`, and English `flaws` instructions for the simulated assistant (never shown to members, but they travel to the browser inside the assistant prompt) |
| `license` | `prepkit-original` |
| `status` | `draft` when authored; a maintainer sets `approved` after review; `retired` hides it |
| `reviewedAt` | ISO time of the content review |
| `verification` | `machine-verified` only for TypeScript scenarios with a defect proof; otherwise `not-machine-verified` |

Defect types: `wrong_logic`, `edge_case`, `concurrency`, `security`, `performance`,
`invented_api` (calls an API that does not exist), `untestable_test` (a shipped test that cannot
fail), `dropped_requirement` (a stated requirement silently missing).

## Defect proofs (TypeScript)

Every TypeScript scenario ships `src/test/scenario-proofs/<slug>/` with `buggy.ts` (byte-identical
to `code`), `fixed.ts` (every defect fixed by an accepted fix) and `proof.test.ts`: one check per
defect that fails on `buggy` and passes on `fixed`. `src/test/scenario-proofs/contract.test.ts`
asserts the byte identity and that every machine-verified scenario has a proof. Scenarios in other
languages are marked `not-machine-verified` in the review hand-off; their authors still run the
code locally and record what they ran.

## Review checklist

- [ ] Original writing and original code; no copied kata, book, course or repository; no real
      company, product or person; invented organisations introduced as "(call it X)".
- [ ] The code is plausible assistant output and every defect is findable from the brief and the
      code alone; the line range covers exactly the defect.
- [ ] Each `why` says what breaks for whom; each accepted fix would really resolve the defect.
- [ ] The verification plan names at least one test that fails on the main bug.
- [ ] Direct-and-verify: each phase's flaws are realistic for that request and do not appear
      before their phase.
- [ ] No claim that a company uses this format; no outcome promise.
- [ ] All eight locales present, natural, glossary terms; no en or em dashes.
- [ ] TypeScript: the proof fails on `buggy.ts` and passes on `fixed.ts` (`pnpm test
      src/test/scenario-proofs`).
- [ ] `pnpm seed:prepkit scenarios-validate` reports no problems.

## Publication (maintainers)

```bash
pnpm seed:prepkit scenarios-validate
# set "status": "approved" in each reviewed file
pnpm seed:prepkit scenarios-dry-run
pnpm seed:prepkit scenarios-import
```

The import upserts by slug and content hash; an unchanged file changes nothing. Members see only
approved scenarios; the answer key leaves the server only after a member's findings are stored.
