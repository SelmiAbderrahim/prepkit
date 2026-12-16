import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import postgres from "postgres";
import { expect, test } from "./support/test";
const subjectLabel = (locale: string): string =>
  JSON.parse(
    readFileSync(
      new URL(`../messages/${locale}.json`, import.meta.url),
      "utf8",
    ),
  ).prepkit.support.subject;
/**
 * Read the result of an action whose form calls router.refresh(). On a
 * loaded host that client refresh has been seen not to commit, so fall back
 * to one fresh load; the result must then be on the page.
 */
async function seeAfterRefresh(target: Page, locator: Locator) {
  try {
    await expect(locator).toBeVisible({ timeout: 10_000 });
  } catch {
    await target.reload();
    await target.waitForLoadState("networkidle");
    await expect(locator).toBeVisible();
  }
}
async function seed(context: BrowserContext) {
  const secret = process.env.E2E_SEED_SECRET;
  if (!secret)
    throw new Error("E2E_SEED_SECRET required for support browser tests");
  const email = `support-${randomUUID()}@example.test`;
  const response = await context.request.post("/api/test/seed-session", {
    headers: { "x-e2e-seed-secret": secret },
    data: { email },
  });
  expect(response.ok()).toBe(true);
  return email;
}
test("member follows a support conversation until it is closed @support", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120_000);
  const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  expect(databaseUrl, "DATABASE_URL is required").toBeTruthy();
  const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
  await seed(context);
  const subject = `Account help ${randomUUID()}`;
  await page.goto("/en/member/support/new");
  // Interact only after each page hydrates: a server-rendered button
  // pressed earlier does nothing (seen on a loaded host).
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("textbox", { name: "Subject", exact: true })
    .fill(subject);
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Please help me access this account again.");
  await page.getByRole("button", { name: "Send request", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/member\/support\/pk-[a-f0-9]+$/);
  const ticketUrl = page.url();
  const publicId = ticketUrl.split("/").at(-1);
  await expect(
    page.getByText("Please help me access this account again.", {
      exact: true,
    }),
  ).toBeVisible();
  // Staff answer by email: the inbound webhook stores the reply and moves
  // the ticket. The rows are written here the way it stores them.
  await sql`insert into prepkit_support_messages (ticket_id, author_type, body, source)
    select id, 'staff', 'We can help you with that account issue.', 'email'
      from prepkit_support_tickets where public_id = ${publicId as string}`;
  await sql`update prepkit_support_tickets
    set status = 'awaiting_member', last_message_at = now()
    where public_id = ${publicId as string}`;
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByText("We can help you with that account issue.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Reply", exact: true })
    .fill("Thank you. I can access the account now.");
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await seeAfterRefresh(
    page,
    page.getByText("Thank you. I can access the account now.", { exact: true }),
  );
  await page
    .getByRole("button", { name: "Mark as resolved", exact: true })
    .click();
  await seeAfterRefresh(page, page.getByText("Resolved", { exact: true }));
  await sql`update prepkit_support_tickets set status = 'closed'
    where public_id = ${publicId as string}`;
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByText(
      "This request is closed. Open a new one if you still need help.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Reply", exact: true }),
  ).toHaveCount(0);
  const other = await browser.newContext();
  await seed(other);
  expect(
    (await other.request.get(`/en/member/support/${publicId}`)).status(),
  ).toBe(404);
  await other.close();
  await sql.end({ timeout: 5 });
});
for (const locale of ["en", "ar"] as const)
  for (const theme of ["light", "dark"] as const)
    test(`support form is accessible in ${locale} ${theme} @support @a11y`, async ({
      page,
      context,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await seed(context);
      await page.goto(`/${locale}/member/support/new`);
      await page.waitForLoadState("networkidle");
      await expect(
        page.getByRole("textbox", { name: subjectLabel(locale), exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: subjectLabel(locale), exact: true }),
      ).toBeEnabled();
      if (locale === "ar")
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      if (theme === "dark")
        await expect(page.locator("html")).toHaveClass(/(?:^|\s)dark(?:$|\s)/);
      else
        await expect(page.locator("html")).not.toHaveClass(
          /(?:^|\s)dark(?:$|\s)/,
        );
      const result = await new AxeBuilder({ page }).analyze();
      expect(
        result.violations.filter(
          (x) => x.impact === "serious" || x.impact === "critical",
        ),
      ).toEqual([]);
    });
