import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "./support/test";

/**
 * Prompt 64 P0-1: every sitemap page in all eight locales and every
 * internal link on those pages answers 200 (directly, or through permanent
 * redirects that end in a 200). Runs `scripts/link-check.mjs` against the
 * built runtime this project points at; one browser project is enough.
 */
test("@link-check every internal link on sitemap pages answers 200", async ({
  baseURL,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium",
    "HTTP-only check; runs once per suite",
  );
  test.setTimeout(60 * 60 * 1000);
  const out = join(mkdtempSync(join(tmpdir(), "prepkit-links-")), "links.json");
  const run = spawnSync(
    process.execPath,
    ["scripts/link-check.mjs", baseURL ?? "", `--out=${out}`],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const report = JSON.parse(readFileSync(out, "utf8")) as {
    sitemapPages: number;
    failures: unknown[];
    sitemapProblems: unknown[];
  };
  await testInfo.attach("link-check.json", {
    body: JSON.stringify(report, null, 2),
    contentType: "application/json",
  });
  expect(report.sitemapPages).toBeGreaterThan(0);
  expect(report.sitemapProblems).toEqual([]);
  expect(report.failures).toEqual([]);
  expect(run.status, run.stdout.slice(-4000)).toBe(0);
});
