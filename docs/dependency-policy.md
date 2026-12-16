# Dependency policy

`pnpm audit --prod --audit-level=high` runs in CI. An advisory may be ignored
only through `pnpm.auditConfig.ignoreGhsas` in `package.json`, and only with a
row in the table below that says why it cannot be reached in production.
`src/lib/security/security-remediation.test.tsx` fails when a row is missing.

## Ignored advisories

| Advisory | Package | Severity | Why it is not reachable |
| --- | --- | --- | --- |
| GHSA-5xrq-8626-4rwp | vitest | critical | Test runner. It enters the production graph only as an optional peer of better-auth. No served module imports it and the Vitest UI server is never started. |
| GHSA-82fw-gwwq-j7x9 | vitest, @vitest/mocker | moderate | Same package and path. |
| GHSA-fx2h-pf6j-xcff | vite | high | Development server only, reached through vitest. Also needs a Windows host. |
| GHSA-v6wh-96g9-6wx3 | vite | moderate | Development server only, Windows UNC paths. |
| GHSA-4w7w-66w2-5vf9 | vite | moderate | Development server only. |
| GHSA-67mh-4wv8-2f99 | esbuild | moderate | Development server only. |
| GHSA-8f24-v5vv-gm5j | next-intl | moderate | The open redirect needs `localePrefix: "as-needed"`. PrepKit uses `localePrefix: "always"` (`src/i18n/routing.ts`). The 3.x line has no patched release. |
| GHSA-4c35-wcg5-mm9h | next-intl | moderate | Needs the `experimental.messages.precompile` plugin option, which is not set. Catalogs are repository files, not user input. |
| GHSA-vfj7-8cjw-p6xm | braces | high | Build time only, through tailwindcss and chokidar. No patched release exists. |
| GHSA-rj75-hqrm-r3gf | postcss-selector-parser | moderate | Build time only, through tailwindcss. Selectors come from repository CSS. |
| GHSA-5gmw-xhrv-c9v3 | tinypool | critical | Test runner pool, reached only through vitest. |
| GHSA-85c8-ppgw-ccpr | tinypool | critical | Same package and path. |
| GHSA-965c-763c-88jm | better-auth | critical | OAuth state used as a magic link. Closed by the advisory's own mitigation: the plugin runs with `storeToken: "hashed"` and `verification.storeIdentifier` stays unset (`src/server/auth/auth.ts`, checked by `src/server/db/prepkit-magic-link-token.integration.test.ts`). The fixed 1.7 line needs a new account column and a data backfill, so it is a separate, planned upgrade. |
| GHSA-r4xp-prcw-77qf | better-auth | high | Only the OAuth Proxy plugin. PrepKit does not use it. |
| GHSA-q84f-53jg-9ppm | better-auth | high | Only the device authorization plugin. PrepKit does not use it. |
| GHSA-587h-7wmj-h5pm | vite | high | Development server only, on Windows. |
| GHSA-mrhx-c7xc-m3w5 | zod | high | Very large arrays can exhaust memory. better-auth gets the fixed 4.x release by override. PrepKit's own schemas use 3.x, which has no fixed release; every array in a member or public request schema has an upper bound. Put a request size limit in the reverse proxy as well. |

Check a build-time or test-only claim with
`find .next/standalone/node_modules -maxdepth 3 -name '<package>'` after
`pnpm build`. The result must be empty.

## Version overrides

`pnpm.overrides` raises `sharp`, `nanoid`, `postcss`, `source-map-js`, `undici`,
`ws`, `cross-spawn`, `semver` and better-auth's `zod` to releases with security
fixes that their parents have not picked up yet. Remove an override when the
parent's own range covers it.

## Patched packages

`patches/` holds changes applied on install. Each patch is explained in
`patches/README.md`. Remove a patch when the upstream release contains the fix.
