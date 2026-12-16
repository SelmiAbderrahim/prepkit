/**
 * Next.js startup hook. `register()` runs once when the server boots.
 *
 * It validates the production environment and nothing else. The first PrepKit
 * admin is a database row, described in `docs/self-hosting.md`.
 */
export async function register(): Promise<void> {
  // The dynamic import MUST live inside the `=== "nodejs"` block (not behind an
  // early return): in the edge build this branch becomes `if (false)`, so
  // webpack dead-code-eliminates the import and never tries to bundle
  // Node-only modules into the edge instrumentation.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Security-critical env first, and AWAITED: a production deploy missing
    // a required secret must die here, in the boot log, rather than at the
    // first request that needs it. `@/lib/env` also self-checks at import
    // time; this call makes the failure deterministic and legible.
    // Next only logs an error thrown here ("Failed to prepare server") and
    // keeps listening, answering every request with a 500. Exit instead, so
    // the container fails its health check and a deploy rolls back. The
    // message names settings, never their values.
    try {
      const { assertProductionEnv } = await import("@/lib/env");
      assertProductionEnv(process.env);
    } catch (error) {
      console.error(
        error instanceof Error ? error.message : "Invalid environment",
      );
      process.exit(1);
    }
  }
}
