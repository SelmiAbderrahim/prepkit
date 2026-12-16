# Translation catalogs

One JSON file per supported locale: `en`, `es`, `fr`, `de`, `ar`, `ru`, `zh` and
`ja`. Arabic renders right to left. `en.json` is the source catalog.

The locale list lives in `src/lib/seo/site.ts`. Errors sent by the API live in
`src/lib/i18n/errors.ts`; each key there also exists under `errors` here.

## Namespaces

| Namespace | Used by |
| --- | --- |
| `prepkit` | All product pages, grouped by surface (`landing`, `directory`, `practice`, `legal`, `support` and so on) |
| `errors` | API error messages |
| `theme`, `ui` | The theme switch and shared loading and notification labels |

## Rules

1. Add a key to all eight files in the same change. Never leave English text in
   another catalog as a placeholder.
2. Keep every ICU placeholder and plural branch that `en.json` has.
3. Put no literal price, date or number format in a message. Pass a value that
   `Intl` has formatted.
4. Keep brand, provider and licence names as they are. Approved terms are
   in `quality/translation-glossary.md`.
5. Imported listings and questions stay in their source language. Translate the
   interface around them, not the content.
6. Layout must work in both directions. Use logical classes such as `ms-*`,
   `pe-*` and `text-start`, never `left` or `right`.

## Check your change

```bash
pnpm i18n:parity
pnpm i18n:references
pnpm i18n:hardcoded
pnpm i18n:glossary
pnpm exec vitest run src/lib/i18n
```
