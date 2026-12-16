import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, test } from "./support/test";

/**
 * Prompt 64 P0-5: a roadmap's "Practice interview" link opens the
 * interviewer with the roadmap's mode preselected, carrying registry ids
 * (`track`, `role`) instead of the roadmap's title. An older title link
 * still opens the default picker.
 */
const seedSecret = process.env.E2E_SEED_SECRET;

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "The link and query parsing are engine independent.",
);

const CASES = [
  {
    slug: "behavioral-star-interviews",
    query: "track=behavioral&role=software-engineer",
    mode: "behavioral",
  },
  {
    slug: "system-design-fundamentals",
    query: "track=system-design&role=backend-engineer",
    mode: "system_design",
  },
] as const;

test("@prepkit-64 roadmap practice links preselect the interviewer type", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  expect(seedSecret, "E2E_SEED_SECRET is required").toBeTruthy();
  const m = JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const seeded = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p64-track-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(seeded.ok()).toBe(true);
  const page = await context.newPage();
  const modeGroup = () =>
    page.getByRole("radiogroup", { name: m.practice.mode });

  for (const item of CASES) {
    await page.goto(`/en/roadmaps/${item.slug}`);
    const link = page
      .getByRole("link", { name: m.practice.title, exact: true })
      .first();
    await expect(link).toHaveAttribute(
      "href",
      `/en/member/interviews?${item.query}`,
    );
    await link.click();
    await page.waitForURL(`**/en/member/interviews?${item.query}`);
    await expect(
      modeGroup().getByRole("radio", {
        name: m.interview.modes[item.mode],
        exact: true,
      }),
    ).toBeChecked({ timeout: 60_000 });
  }

  await context.close();

  // An older link with the roadmap title as the role falls back safely: a
  // fresh member (no saved setup draft) gets the default interviewer.
  const fresh = await browser.newContext({ reducedMotion: "reduce" });
  const again = await fresh.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": seedSecret as string },
    data: {
      email: `p64-track-old-${randomUUID().slice(0, 8)}@example.test`,
    },
  });
  expect(again.ok()).toBe(true);
  const old = await fresh.newPage();
  const response = await old.goto(
    "/en/member/interviews?role=Behavioral+interviews+with+STAR&track=chess",
  );
  expect(response?.status()).toBe(200);
  await expect(
    old
      .getByRole("radiogroup", { name: m.practice.mode })
      .getByRole("radio", { name: m.interview.modes.technical, exact: true }),
  ).toBeChecked({ timeout: 60_000 });
  await fresh.close();
});
