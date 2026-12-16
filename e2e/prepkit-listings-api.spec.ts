import { execFileSync } from "node:child_process";

import postgres from "postgres";
import { expect, test } from "./support/test";

const slugs = ["api-locale-alpha", "api-locale-beta"] as const;
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

test.describe("PrepKit listing API locales @prepkit-listings @smoke", () => {
  test.beforeAll(async () => {
    if (!databaseUrl)
      throw new Error(
        "TEST_DATABASE_URL or DATABASE_URL is required for the listing API smoke",
      );
    execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "pipe",
    });
    const sql = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      await sql`delete from prepkit_listings where slug in ${sql(slugs)}`;
      for (const [index, slug] of slugs.entries()) {
        await sql`
          insert into prepkit_listings
            (id, slug, title, description, url, type, difficulty,
             price_model, price_minor, currency, featured, sponsored,
             disclosure, submitted_by, status, upvotes, source_repo,
             source_commit, license, last_synced, attribution, content_mode,
             version, created_at, updated_at)
          values
            (${`14000000-0000-4000-8000-00000000002${index}`}, ${slug},
             ${`Locale API Fixture ${index}`},
             'Synthetic original fixture; contains no licensed body content.',
             ${`https://example.invalid/${slug}`}, 'resource', 'easy',
             'free', null, null, false, false, null, null, 'pending',
             ${2 - index}, 'tech-interview-handbook', null, 'mit', null,
             ${sql.json({
               sourceUrl: `https://example.invalid/source/${slug}`,
               party: "Synthetic Fixture Publisher",
               notice: "Synthetic test notice.",
               licenseSnapshotHash: null,
               acquisitionMethod: "manual",
               contentHash: null,
               modificationNote: "Created for API smoke testing.",
               section: "directory",
             })}, 'original', 1,
             ${new Date(`2026-09-25T12:00:0${index}.000Z`)},
             ${new Date(`2026-09-25T12:00:0${index}.000Z`)})
        `;
        await sql`
          update prepkit_listings set status='approved'
          where slug=${slug}
        `;
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  test.afterAll(async () => {
    if (!databaseUrl) return;
    const sql = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      await sql`delete from prepkit_listings where slug in ${sql(slugs)}`;
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  test("returns identical result sets and localized validation errors in English LTR and Arabic RTL", async ({
    request,
  }) => {
    const query = encodeURIComponent(
      JSON.stringify({ query: "Locale API Fixture", limit: 10 }),
    );
    const results: Record<string, unknown>[] = [];
    for (const locale of ["en", "ar"] as const) {
      const response = await request.get(
        `/api/trpc/listings.search?input=${query}`,
        { headers: { "accept-language": locale } },
      );
      expect(response.status()).toBe(200);
      const payload = await response.json();
      const data = payload.result.data.json ?? payload.result.data;
      results.push(data);
      expect(data.items.map((item: { slug: string }) => item.slug)).toEqual([
        ...slugs,
      ]);
      expect(
        data.items.every(
          (item: Record<string, unknown>) =>
            item.license === "mit" &&
            Boolean(item.attribution) &&
            !("submittedBy" in item),
        ),
      ).toBe(true);
    }
    expect(results[1]).toEqual(results[0]);

    for (const [locale, message] of [
      ["en", "Check the listing details and try again."],
      ["ar", "تحقق من تفاصيل المورد وحاول مرة أخرى."],
    ] as const) {
      const invalid = encodeURIComponent(JSON.stringify({ limit: 0 }));
      const response = await request.get(
        `/api/trpc/listings.search?input=${invalid}`,
        { headers: { "accept-language": locale } },
      );
      expect(response.status()).toBe(400);
      const payload = await response.json();
      expect(payload.error.json?.message ?? payload.error.message).toBe(
        message,
      );
    }
  });
});
