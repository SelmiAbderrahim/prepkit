# Patched packages

## next

`next@15.5.31.patch` backports React's MIT-licensed hydration cursor fix from
[commit c18662405](https://github.com/react/react/commit/c18662405cc436646411647f8a8965c1c0594c3c)
([pull request 35494](https://github.com/react/react/pull/35494)) into the React
DOM client that Next.js bundles. Server renderers and package versions are
unchanged.

Without it, React can compare a parent element against its own child when a
server component resolves during a concurrent hydration yield. It then throws
away correct server HTML and renders the page again. PrepKit's directory pages
hit this in the header and in listing cards.

Keep the patch until the React DOM client inside the installed Next.js release
contains the fix. After a Next.js upgrade, rename the file to the new version
and run `pnpm install`; pnpm stops when the patch no longer applies.
