# Styling guide

PrepKit uses Tailwind CSS with design tokens. The full reference, with every
component and its accessibility notes, is
[docs/prepkit-design-system.md](docs/prepkit-design-system.md).

## Tokens

Tokens are CSS variables in `src/styles/globals.css`, exposed to Tailwind as the
`pk` palette in `tailwind.config.ts`. Dark mode redefines the same names under
`.dark`, so a component needs no `dark:` colour classes.

| Use | Classes |
| --- | --- |
| Page, card, recessed area, overlay | `bg-pk-canvas`, `bg-pk-surface`, `bg-pk-sunken`, `bg-pk-raised` |
| Body and secondary text | `text-pk-ink`, `text-pk-ink-muted` |
| Dividers and control borders | `border-pk-line`, `border-pk-line-strong` |
| Primary action and selected state | `bg-pk-accent`, `text-pk-accent-ink`, `bg-pk-accent-soft`, `text-pk-accent-text` |
| Status | `success`, `warning`, `danger`, `info`, each with a `-soft` background |
| Radius | `rounded-pk-sm` (6px), `rounded-pk` (10px), `rounded-pk-lg` (12px), `rounded-pk-xl` (20px) |
| Elevation | `shadow-pk-sm`, `shadow-pk-md` |

Never write a hex, `hsl()` or stock Tailwind colour in a component. If no token
fits, propose one in the pull request.

## Rules

1. Reuse `src/components/prepkit/` (`button`, `card`, `field`, `callout`, `tag`,
   `data-table`, `empty-state`, `confirm-dialog`) before you build something new.
2. Use logical utilities: `ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`,
   `start-*`. `pnpm guard:logical-properties` fails on `left` and `right`.
3. Let text wrap. German and Russian run long, and Arabic, Chinese and Japanese
   need more line height.
4. Show the focus ring. Every control works with the keyboard and has an
   accessible name.
5. Keep text contrast at AA in both themes, and never signal state by colour
   alone.
6. Animate only colour, opacity and transform, for 150 to 200 ms, and stop under
   `prefers-reduced-motion`.
7. Reserve space for images and late content, so nothing shifts.

Check a visual change in English and Arabic, light and dark, at phone and desktop
width.
