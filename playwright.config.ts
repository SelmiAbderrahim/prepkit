import { defineConfig, devices } from "@playwright/test";

process.env.TZ ??= "UTC";

const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ??
  (process.env.CI ? "http://localhost:3100" : "http://localhost:3000");
const webServerPort = new URL(baseURL).port || "3000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // PLAYWRIGHT_WORKERS caps parallelism on shared/loaded machines (the
  // country certification runner uses it); CI stays fully serialized.
  workers: process.env.CI
    ? 1
    : process.env.PLAYWRIGHT_WORKERS
      ? Number(process.env.PLAYWRIGHT_WORKERS)
      : undefined,
  reporter: process.env.CI ? "github" : "list",
  // How long an assertion waits for its condition. The default suits an
  // idle machine; the certification runner raises it on a shared host. It
  // changes how long a check may take, never what is checked.
  expect: {
    timeout: Number(process.env.PLAYWRIGHT_EXPECT_TIMEOUT_MS ?? 5_000),
  },
  // Default time for one case; a case that needs more sets its own.
  timeout: Number(process.env.PLAYWRIGHT_TEST_TIMEOUT_MS ?? 30_000),
  use: {
    baseURL,
    trace: "on-first-retry",
    // Reduce motion globally for deterministic runs (and the a11y sweep).
    // In @playwright/test@1.61 `reducedMotion` is not a top-level `use`
    // option (only `colorScheme` is) — it's set via `contextOptions`.
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    // Cases tagged @desktop-only drive the desktop header, rail or sidebar;
    // cases tagged @phone-only drive the phone drawer. Each is declared only
    // for the projects it applies to: a runtime test.skip() would report as
    // skipped, which certification counts as a defect.
    {
      name: "chromium",
      grepInvert: /@phone-only/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "webkit",
      grepInvert: /@phone-only/,
      use: { ...devices["Desktop Safari"] },
      // CDP CPU throttling is Chromium-only; the hydration cases would only
      // report as skipped, which certification counts as a defect.
      testIgnore: /prepkit-hydration\.spec\.ts$/,
    },
    {
      name: "mobile",
      grepInvert: /@desktop-only/,
      // The hydration cases drive the desktop sidebar and filter rail, which
      // the phone layout hides; they are desktop Chromium cases only.
      testIgnore: /prepkit-hydration\.spec\.ts$/,
      // Prompt-level fast gates exercise mobile Chromium; the dedicated
      // cross-browser certification runs WebKit separately.
      use: { ...devices["iPhone 15"], browserName: "chromium" },
    },
  ],
  // `PLAYWRIGHT_SKIP_WEBSERVER` is for a run against a server that is already
  // up: it skips the `next build` this config would otherwise start in CI.
  webServer:
    process.env.CI && !process.env.PLAYWRIGHT_SKIP_WEBSERVER
      ? {
          command: `pnpm build && exec node scripts/start-playwright-server.mjs ${webServerPort}`,
          // Synthetic, local-only values keep the self-hosted smoke reproducible
          // when the command is run outside GitHub Actions. Explicit operator/CI
          // values always win; none of these placeholders is a usable credential.
          env: {
            ...process.env,
            DATABASE_URL:
              process.env.DATABASE_URL ?? "postgres://app@127.0.0.1:55444/app",
            BETTER_AUTH_SECRET:
              process.env.BETTER_AUTH_SECRET ??
              "playwright-placeholder-not-a-real-credential",
            BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? baseURL,
            NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL ?? baseURL,
            RESEND_API_KEY:
              process.env.RESEND_API_KEY ?? "playwright-resend-key",
            RESEND_FROM_EMAIL:
              process.env.RESEND_FROM_EMAIL ?? "playwright@example.invalid",
            PLAYWRIGHT_IN_MEMORY_EMAIL:
              process.env.PLAYWRIGHT_IN_MEMORY_EMAIL ?? "1",
          },
          url: baseURL,
          reuseExistingServer: false,
          // Covers a cold `next build` on a GitHub-hosted runner (no Next
          // cache, 2 vCPU) plus server boot. PrepKit's generated directory
          // routes can keep static generation busy after compilation.
          timeout: 600_000,
        }
      : undefined,
});
