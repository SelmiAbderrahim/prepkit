/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";

describe(".env.example", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("is accepted as it stands, so the quick start can start the server", async () => {
    const example = parseEnv(readFileSync(".env.example", "utf8"));
    for (const name of Object.keys(process.env))
      if (/^(NEXT_PUBLIC_|PREPKIT_|POLAR_|RESEND_|POSTHOG_)/.test(name))
        vi.stubEnv(name, undefined);
    for (const [name, value] of Object.entries(example))
      vi.stubEnv(name, value);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SKIP_ENV_VALIDATION", undefined);
    vi.resetModules();
    const { env } = await import("./env");
    expect(env.DATABASE_URL).toBe(example.DATABASE_URL);
  });
});
