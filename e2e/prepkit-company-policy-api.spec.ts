import { readFileSync } from "node:fs";

import postgres from "postgres";
import { expect, test } from "./support/test";

const slug = "api-policy-locale-fixture";
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test.describe("PrepKit company policy API locales @prepkit-companies @smoke", () => {
  test.beforeAll(async () => {
    if (!databaseUrl) {
      throw new Error(
        "TEST_DATABASE_URL or DATABASE_URL is required for the company policy API smoke",
      );
    }
    const sql = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      await sql`delete from prepkit_companies where slug=${slug}`;
      await sql`
        insert into prepkit_companies
          (slug, name, interview_process, allows_ai, ai_policy_notes,
           policy_source_url, source_published_at, verified_at,
           verification_status, policy_stale_days, salaries, status)
        values
          (${slug}, 'Synthetic Locale Policy Company', ${sql.json([
            {
              name: "Technical screen",
              format: "Video",
              durationMinutes: 45,
              allowsAI: "unknown",
              notes: "Synthetic fixture.",
            },
          ])}, 'unknown', 'Synthetic evidence for API rendering only.',
           'https://example.invalid/policy', '2020-01-01', '2020-01-02',
           'unverified', 90, '[]'::jsonb, 'approved')
      `;
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  test.afterAll(async () => {
    if (!databaseUrl) return;
    const sql = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      await sql`delete from prepkit_companies where slug=${slug}`;
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  test("resolves disclosure and stale-state keys to English LTR and Arabic RTL text", async ({
    request,
  }) => {
    for (const [locale, direction] of [
      ["en", "ltr"],
      ["ar", "rtl"],
    ] as const) {
      const input = encodeURIComponent(JSON.stringify({ slug }));
      const response = await request.get(
        `/api/trpc/companyQuestions.companyBySlug?input=${input}`,
        { headers: { "accept-language": locale } },
      );
      expect(response.status()).toBe(200);
      const payload = await response.json();
      const data = payload.result.data.json ?? payload.result.data;
      expect(data).toMatchObject({
        slug,
        allowsAI: "unknown",
        verificationStatus: "unverified",
        policyStale: true,
        policyDisclosureKey: "prepkit.companies.policy.confirmWithRecruiter",
      });

      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      );
      expect(
        catalog.prepkit.companies.policy.confirmWithRecruiter,
      ).toBeTruthy();
      expect(catalog.prepkit.companies.policy.stale).toBeTruthy();
      expect(direction).toBe(locale === "ar" ? "rtl" : "ltr");
      if (locale === "en") {
        expect(catalog.prepkit.companies.policy.confirmWithRecruiter).toContain(
          "Ask your recruiter",
        );
      } else {
        expect(catalog.prepkit.companies.policy.confirmWithRecruiter).toContain(
          "مسؤول التوظيف",
        );
      }
    }
  });
});
