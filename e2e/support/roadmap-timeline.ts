import { type Page, expect } from "@playwright/test";

/**
 * Prompt 66: roadmap steps are timeline cards. A step is marked with its
 * "Mark as done" button inside the card body (no checkbox), its status is
 * `data-status` on the row, and `#roadmap-node-<id>` is now the card's
 * header button (the legacy deep-link target).
 */
export const stepRow = (page: Page, id: string) =>
  page.locator(`[data-timeline-step="${id}"]`);

export const stepHeader = (page: Page, id: string) =>
  page.locator(`[id="roadmap-node-${id}"]`);

export const markButton = (page: Page, id: string) =>
  page.locator(`[data-mark-step="${id}"]`);

/**
 * Opens the step's card when it is closed. Marking the previous step done
 * opens the next card once the save lands, so a click can cross that
 * automatic open and close the card again; retry until it stays open.
 */
export async function openStep(page: Page, id: string) {
  const header = stepHeader(page, id);
  await header.scrollIntoViewIfNeeded();
  await expect(async () => {
    if ((await header.getAttribute("aria-expanded")) !== "true")
      await header.click();
    await expect(header).toHaveAttribute("aria-expanded", "true", {
      timeout: 2_000,
    });
  }).toPass({ timeout: 20_000 });
}

/** The mark button is ready once progress has loaded and no save runs. */
export async function expectMarkReady(
  page: Page,
  id: string,
  timeout = 20_000,
) {
  await expect(markButton(page, id)).not.toHaveAttribute(
    "aria-disabled",
    "true",
    {
      timeout,
    },
  );
}

/** Opens the card and presses "Mark as done" / "Mark as not done". */
export async function pressMark(page: Page, id: string) {
  await openStep(page, id);
  await expectMarkReady(page, id);
  await markButton(page, id).click();
}

export async function expectDone(page: Page, id: string, done = true) {
  const row = stepRow(page, id);
  if (done) await expect(row).toHaveAttribute("data-status", "done");
  else await expect(row).not.toHaveAttribute("data-status", "done");
}

/** The id of the first step on the page that is not done. */
export async function firstOpenStepId(page: Page) {
  const row = page
    .locator('main [data-timeline-step]:not([data-status="done"])')
    .first();
  const id = await row.getAttribute("data-timeline-step");
  expect(id).toBeTruthy();
  return id as string;
}
