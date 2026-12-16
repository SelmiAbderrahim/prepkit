# Contributing to PrepKit

Thank you for helping. Bug fixes, corrections to content, translations and
documentation are all welcome. For a new feature or a change to the schema,
privacy or licensing, open an issue first so that we agree on the
direction before you write code.

PrepKit is before 1.0 and moves quickly. Expect breaking changes between minor
versions.

## Set up

Follow the quick start in the [README](README.md), then start the test services:

```bash
make test-infra
```

[AGENTS.md](AGENTS.md) holds the engineering rules, and
[TESTING.md](TESTING.md) explains the suites and their variables.

## Make a change

1. Fork the repository and create a branch from `main`, for example
   `fix/search-empty-query`.
2. Keep the pull request to one subject, with tests for changed behaviour.
3. Use [Conventional Commits](https://www.conventionalcommits.org), such as
   `fix(search): keep filters after an empty query`. The pull request title
   follows the same format, because it becomes the commit on `main` and feeds
   the changelog.
4. Run the checks:

   ```bash
   pnpm typecheck
   pnpm lint
   pnpm i18n:parity
   pnpm test
   ```

5. Open the pull request and fill in the template. Add screenshots for a visual
   change.

Git hooks are optional: `pnpm exec lefthook install`. They need
[gitleaks](https://github.com/gitleaks/gitleaks) on your machine.

## Content and translations

- **Corrections and takedowns:** use the content issue form. You do not need to
  write code.
- **Imported content:** we accept a source only with a clear licence. Read
  [docs/content-licensing.md](docs/content-licensing.md) first.
- **Original questions:** see
  [docs/content/original-questions.md](docs/content/original-questions.md).
- **Round scenarios:** see [docs/content/scenarios.md](docs/content/scenarios.md).
- **Guide pages:** see [docs/content/guide-pages.md](docs/content/guide-pages.md).
- **Interface text:** see [messages/README.md](messages/README.md).

Submit only text that you wrote or may license, and say so in the pull request if
an AI tool wrote a substantial part of it.

## Review

A maintainer reviews each pull request. CI must pass, and the maintainer may ask
for changes or a smaller scope. We squash on merge. Reviews are done in spare
time, so please allow a few days.

## Licence

By contributing you agree that your contribution is licensed under
[AGPL-3.0-only](LICENSE).
