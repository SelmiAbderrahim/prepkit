// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

/** Entry points `scripts/run-prepkit-ingestion.mjs` agrees to bundle and run. */
function entryPoints(): string[] {
  const runner = read("scripts/run-prepkit-ingestion.mjs");
  const block = /const allowed = new Set\(\[([\s\S]*?)\]\)/.exec(runner)?.[1];
  return [...(block ?? "").matchAll(/"(scripts\/[^"]+\.ts)"/g)].map(
    (match) => match[1] as string,
  );
}

describe("PrepKit job entry points terminate", () => {
  it("finds the runner's allowlist", () => {
    expect(entryPoints()).toContain("scripts/prepkit-submission-badges.ts");
    expect(entryPoints().length).toBeGreaterThanOrEqual(9);
  });

  // The shared pool in `src/server/db/client.ts` has no idle timeout, so a
  // job that imports it and only falls off the end of the module never exits.
  // The badge job did exactly that: it printed its result and then sat until
  // the scheduler's 15-minute timeout marked the run as failed.
  it.each(entryPoints())("%s exits or closes its own connection", (entry) => {
    const source = read(entry);
    const sharedPool = /from "(?:@|\.\.\/src)\/server\/db\/client"/.test(
      source,
    );
    if (sharedPool) {
      expect(source).toMatch(/\bprocess\.exit\(/);
      return;
    }
    // Entry points that open their own connection must close it or exit.
    const ownConnection = /\bpostgres\(/.test(source);
    if (ownConnection) expect(source).toMatch(/\.end\(\)|\bprocess\.exit\(/);
  });
});

describe("self-hosting guide agrees with the production boot check", () => {
  const required = [
    ...(/PRODUCTION_REQUIRED_ENV = \[([\s\S]*?)\]/
      .exec(read("src/lib/env.ts"))?.[1]
      ?.matchAll(/"([A-Z_]+)"/g) ?? []),
  ].map((match) => match[1] as string);
  const guide = read("docs/self-hosting.md");

  it("reads the required names", () => {
    expect(required).toEqual(["RESEND_API_KEY", "RESEND_FROM_EMAIL"]);
  });

  // A production boot without one of these refuses to serve, so offering
  // "unset it" as a kill switch would take the whole site down.
  it.each(required)("never tells an operator to unset %s", (name) => {
    expect(guide).not.toMatch(new RegExp(`\\| Unset \`${name}\``, "i"));
    expect(guide).toContain(`\`${name}\``);
  });
});
