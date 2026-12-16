import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import postgres from "postgres";
import { expect, test } from "./support/test";

import { databaseUrl, seedMember } from "./support/prompt67";

/**
 * Prompt 67 Phase 4, flow (4): a published AI-policy change reaches the
 * public history and the changes page; a member who saved the company sees
 * the in-app notice and clears it; the notification job records the email of
 * a member who asked for one. The published entry is written directly, on the disposable database under test.
 */
const m = JSON.parse(readFileSync("messages/en.json", "utf8")).prepkit;
const NOTE = `Synthetic note ${randomUUID().slice(0, 8)}: the careers page now dates its AI rules.`;

test.describe("@prepkit-67 change alerts", () => {
  test("a published change reaches history, notice and delivery", async ({
    browser,
  }) => {
    test.setTimeout(420_000);
    expect(databaseUrl, "DATABASE_URL is required").toBeTruthy();
    const sql = postgres(databaseUrl as string, { max: 1, prepare: false });
    try {
      const [company] = await sql<{ id: string; slug: string; name: string }[]>`
        select id, slug, name from prepkit_companies
        where status = 'approved' and allows_ai <> 'unknown'
          and verification_status <> 'unverified'
          and verified_at > now() - make_interval(days => policy_stale_days)
        order by name limit 1`;
      expect(company, "an approved company").toBeTruthy();
      const day = `2026-12-${String(1 + Math.floor(Math.random() * 12)).padStart(2, "0")}`;
      const oldDay = `2025-${String(1 + Math.floor(Math.random() * 9)).padStart(2, "0")}-15`;
      const key = createHash("sha256").update(randomUUID()).digest("hex");
      await sql`insert into prepkit_company_changes
        (company_id, change_type, field, old_value, new_value, source_url, source_date, status, origin, idempotency_key, note, published_at)
        values (${company!.id}, 'ai_policy', 'sourcePublishedAt', ${oldDay}, ${day},
          'https://example.com/careers/ai', ${day}, 'published', 'admin', ${key}, ${NOTE}, now())`;

      // Watchers: one only saved the company, one also chose email alerts.
      const quiet = await browser.newContext({ reducedMotion: "reduce" });
      const alerted = await browser.newContext({ reducedMotion: "reduce" });
      for (const context of [quiet, alerted]) {
        context.setDefaultNavigationTimeout(120_000);
        context.setDefaultTimeout(60_000);
      }
      const quietEmail = await seedMember(quiet);
      const alertedEmail = await seedMember(alerted);
      // A magic-link sign-in verifies the address; the seed does not.
      await sql`update users set email_verified = true
        where email in ${sql([quietEmail, alertedEmail])}`;
      for (const email of [quietEmail, alertedEmail])
        await sql`insert into prepkit_favorites (user_id, target_type, target_id)
          select id, 'company', ${company!.id} from users where email = ${email}
          on conflict do nothing`;
      await sql`insert into prepkit_member_preferences (user_id, policy_alerts, policy_alerts_consent_at, locale)
        select id, 'each', now(), 'en' from users where email = ${alertedEmail}
        on conflict (user_id) do update set policy_alerts = 'each', policy_alerts_consent_at = now()`;

      const page = await quiet.newPage();
      // Public, in the server HTML: the company's history and the changes page.
      const html = await (
        await page.request.get("/en/companies/ai-policies")
      ).text();
      expect(html).toContain("data-company-history");
      expect(html).toContain(NOTE);
      await page.goto("/en/companies/ai-policies/changes");
      await expect(page.getByText(NOTE).first()).toBeVisible();

      // The first watcher sees an in-app notice and clears it.
      const quietPage = await quiet.newPage();
      await quietPage.goto("/en/member");
      const notice = quietPage.locator("[data-change-notice]");
      await expect(notice).toContainText(company!.name);
      await notice
        .getByRole("button", { name: m.companyChanges.notice.markSeen })
        .click();
      await expect(quietPage.locator("[data-change-notice]")).toHaveCount(0, {
        timeout: 60_000,
      });

      // After the settle window the job records one email for the alerted watcher.
      await sql`update prepkit_company_changes set published_at = now() - interval '20 minutes'
        where idempotency_key = ${key}`;
      const out = execFileSync(
        "node",
        [
          "scripts/run-prepkit-ingestion.mjs",
          "scripts/prepkit-notifications.ts",
        ],
        {
          encoding: "utf8",
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            TZ: "UTC",
            DATABASE_URL: databaseUrl as string,
            PREPKIT_FEATURE_CHANGE_ALERTS: "true",
            PREPKIT_NOTIFICATIONS_SEND: "true",
            PREPKIT_NEWSLETTER_SECRET:
              "placeholder-secret-for-local-newsletter",
            NEXT_PUBLIC_APP_URL: "http://localhost:3167",
            // Placeholders the runtime env schema requires; the job uses
            // neither (no auth, no encrypted fields).
            BETTER_AUTH_SECRET: "placeholder-secret-for-local-auth-session",
            PII_ENCRYPTION_KEY: "0".repeat(64),
          } as unknown as NodeJS.ProcessEnv,
        },
      );
      expect(JSON.parse(out.trim().split("\n").at(-1) ?? "{}")).toMatchObject({
        failed: 0,
      });
      const [delivery] = await sql<{ status: string }[]>`
        select d.status from prepkit_notification_deliveries d
        join users u on u.id = d.user_id
        where u.email = ${alertedEmail} and d.category = 'policy_alert'`;
      expect(delivery?.status).toBe("sent");
      const quietDeliveries =
        await sql`select 1 from prepkit_notification_deliveries d
        join users u on u.id = d.user_id where u.email = ${quietEmail}`;
      expect(quietDeliveries).toHaveLength(0);
      for (const context of [quiet, alerted]) await context.close();
    } finally {
      await sql.end({ timeout: 5 });
    }
  });
});
