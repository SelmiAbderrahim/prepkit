import { expect, test } from "./support/test";

import {
  LOCALES,
  expandRoutes,
  findSsrProblems,
} from "../scripts/check-prepkit-ssr-output.mjs";

/**
 * Prompt 62 V.4: no rendered page of the built runtime may contain an
 * unfinished legal placeholder, or a raw `prepkit.` key.
 * Public routes run signed out in all 8 locales; member routes
 * run as a seeded member.
 */

const seedSecret = process.env.E2E_SEED_SECRET;

const MEMBER_ROUTES = [
  "/{locale}/member",
  "/{locale}/member/saved",
  "/{locale}/member/progress",
  "/{locale}/member/interviews",
  "/{locale}/member/settings",
  "/{locale}/member/support",
  "/{locale}/member/privacy",
];

test("@smoke @prepkit-ssr-output public pages render no placeholder or raw key", async ({
  request,
}) => {
  test.setTimeout(300_000);
  const failures: string[] = [];
  for (const path of expandRoutes()) {
    const res = await request.get(path);
    for (const problem of findSsrProblems(await res.text()))
      failures.push(`${path}: ${problem.id}: ${problem.excerpt}`);
  }
  expect(failures).toEqual([]);
});

test("@smoke @prepkit-ssr-output member pages render no placeholder or raw key", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const context = await browser.newContext();
  const seed = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret! },
    data: {
      email: "prepkit-ssr-output@example.test",
    },
  });
  expect(seed.ok()).toBe(true);
  const failures: string[] = [];
  for (const path of expandRoutes(MEMBER_ROUTES, LOCALES)) {
    const res = await context.request.get(path);
    for (const problem of findSsrProblems(await res.text()))
      failures.push(`${path}: ${problem.id}: ${problem.excerpt}`);
  }
  await context.close();
  expect(failures).toEqual([]);
});
