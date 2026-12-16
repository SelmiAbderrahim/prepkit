import { expect, test } from "./support/test";

/**
 * Prompt 64 P1-2 / P2-1: a roadmap step lists PrepKit's own practice
 * questions under "Check yourself", and each question page links back to
 * every step that uses it. Following a back link opens the step's card and
 * focuses its header (prompt 66: steps are timeline cards; the legacy
 * `#roadmap-node-<id>` anchor still works). Guest only; nothing is saved.
 */
const QUESTION = "payments-double-entry-ledger-design";

test("a step links its practice question and the question links back", async ({
  page,
}) => {
  await page.goto(`/en/questions/practice/${QUESTION}`);
  const backLinks = page.locator("[data-practice-roadmaps] a");
  await expect(backLinks.first()).toBeVisible();
  const link = backLinks.filter({
    has: page.locator("text=/./"),
  });
  const hrefs = await link.evaluateAll((items) =>
    items.map((item) => item.getAttribute("href") ?? ""),
  );
  const target = hrefs.find((href) =>
    href.startsWith("/en/roadmaps/system-design-fundamentals#roadmap-node-"),
  );
  expect(target, hrefs.join("\n")).toBeTruthy();
  const nodeId = (target as string).split("#roadmap-node-")[1] as string;

  await page.locator(`a[href="${target}"]`).click();
  await expect(page).toHaveURL(
    new RegExp(
      `/en/roadmaps/system-design-fundamentals#roadmap-node-${nodeId}$`,
    ),
    { timeout: 60_000 },
  );
  const header = page.locator(`#roadmap-node-${nodeId}`);
  await expect(header).toBeVisible();
  await expect(header).toBeFocused({ timeout: 15_000 });
  await expect(header).toHaveAttribute("aria-expanded", "true");

  // The same step lists the question under "Check yourself".
  const step = page.locator(`[data-timeline-step="${nodeId}"]`);
  const practice = step.locator("[data-check-yourself]");
  await expect(practice).toContainText("Check yourself");
  await expect(
    practice.locator(`a[href="/en/questions/practice/${QUESTION}"]`),
  ).toBeVisible();
  await expect(practice).toContainText("PrepKit's estimate");
});

test("Check yourself is translated and RTL-safe in Arabic", async ({
  page,
}) => {
  await page.goto("/ar/roadmaps/behavioral-star-interviews");
  const block = page.locator("[data-check-yourself]").first();
  await expect(block).toContainText("اختبر نفسك");
  await expect(block.locator("a").first()).toHaveAttribute(
    "href",
    /^\/ar\/questions\/practice\/behavioral-/,
  );
  expect(
    await page.evaluate(() => document.documentElement.getAttribute("dir")),
  ).toBe("rtl");
});
