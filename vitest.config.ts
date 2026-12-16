import path from "node:path";
import { defineConfig } from "vitest/config";

process.env.TZ ??= "UTC";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // The real `server-only` package throws on import to gate Client
      // Components. Tests run server code directly, so alias it to an
      // empty module that re-exports nothing.
      "server-only": path.resolve(__dirname, "./src/test/server-only-shim.ts"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    // Mirror the `build` script (`SKIP_ENV_VALIDATION=true next build`) so
    // `createEnv` imports cleanly in any test environment. Server modules
    // that read `env.*` (e.g. crypto under the node-env pragma) then work
    // without every secret being present in the test process.
    //
    // `NEXT_PUBLIC_APP_URL` is pinned to the code's own unset-env fallback
    // (`src/lib/seo/site.ts`) so suites — snapshots especially — resolve the
    // same canonical host whether or not a shell exports a deploy URL.
    env: {
      SKIP_ENV_VALIDATION: "true",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      TZ: "UTC",
      // Prompt 67: suites run with the feature switches on; the cases that
      // prove the switched-off behaviour stub these values themselves.
      PREPKIT_FEATURE_TARGETED_PREP: "true",
      PREPKIT_FEATURE_WEAKNESS_LOOP: "true",
      PREPKIT_FEATURE_CHANGE_ALERTS: "true",
      PREPKIT_FEATURE_AI_ROUNDS: "true",
    },
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["node_modules", ".next", "e2e"],
    // The DB integration tests each reset the `public` schema in their
    // `beforeAll`. Running them in parallel
    // racing on the same Postgres would clobber each other; serialize
    // file execution so they share the DB cleanly. The cost is ~1-2s on
    // the unit-only suite, which is fine.
    fileParallelism: false,
    coverage: {
      provider: "v8",
      // `text` + `html` are for humans. `json` emits
      // `coverage/coverage-final.json` — the machine-readable input the CI
      // diff-coverage gate consumes (`scripts/diff-coverage.mjs`, run by
      // the `coverage` job in `.github/workflows/ci.yml`). `lcov` is
      // for report viewers consuming the uploaded artifact.
      reporter: ["text", "html", "json", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.d.ts", "src/test/**"],
      // No global thresholds: CI checks the lines a pull request changes
      // (`test:diff-coverage`) and the source manifest
      // (`vitest.prepkit.config.ts`).
    },
  },
});
