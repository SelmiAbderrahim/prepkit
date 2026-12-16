import postgres from "postgres";
import { expect, test } from "./support/test";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

function unwrap(payload: { result?: { data?: unknown } }) {
  const data = payload.result?.data;
  if (data && typeof data === "object" && "json" in data) {
    return data.json;
  }
  return data;
}

test.describe("PrepKit submission API locales @prepkit-submissions @smoke", () => {
  test("creates once, returns a typed duplicate, and localizes states in English LTR and Arabic RTL", async ({
    request,
  }, testInfo) => {
    if (!databaseUrl) {
      throw new Error(
        "TEST_DATABASE_URL or DATABASE_URL is required for the submission API smoke",
      );
    }
    const project = testInfo.project.name
      .replace(/[^a-z0-9]/gi, "-")
      .toLowerCase();
    const expected = {
      en: {
        state: "Draft",
        duplicate: "This resource is already listed or waiting for review.",
      },
      ar: {
        state: "مسودة",
        duplicate: "هذا المورد مدرج بالفعل أو ينتظر المراجعة.",
      },
    } as const;
    const sql = postgres(databaseUrl, { max: 1, prepare: false });

    try {
      for (const [index, locale] of (["en", "ar"] as const).entries()) {
        const resourceUrl = `https://8.8.8.8/prompt-24-${project}-${locale}`;
        await sql`delete from prepkit_submissions where normalized_url=${resourceUrl}`;
        const input = {
          proposal: {
            title: `Synthetic ${locale.toUpperCase()} submission`,
            description:
              "Synthetic original API fixture with no personal data.",
            url: resourceUrl,
            publisherName: "Synthetic Fixture Publisher",
            type: "resource",
            difficulty: "medium",
            priceModel: "free",
            priceMinor: null,
            currency: null,
            disclosure: null,
            categories: ["algorithms"],
            tags: ["arrays"],
            roles: ["software-engineer"],
            languages: ["typescript"],
            originalContentConfirmed: true,
          },
          listingKind: "free_with_badge",
          email: `prompt-24-${project}-${locale}@example.invalid`,
          locale,
        };
        const headers = {
          "accept-language": locale,
          "x-forwarded-for": `8.8.${index + 1}.${project === "chromium" ? 1 : project === "webkit" ? 2 : 3}`,
        };
        const createdResponse = await request.post(
          "/api/trpc/submissions.create",
          {
            data: input,
            headers,
          },
        );
        expect(createdResponse.status()).toBe(200);
        const created = unwrap(await createdResponse.json()) as {
          id: string;
        };
        expect(created).toMatchObject({
          kind: "created",
          status: "draft",
          message: expected[locale].state,
        });

        const sameUrl = {
          ...input,
          proposal: {
            ...input.proposal,
            url: `${resourceUrl}/?utm_source=playwright`,
          },
        };
        // The same guest sending the same resource again gets a fresh code
        // on the same draft, not a refusal (prompt 58, D33).
        const reissuedResponse = await request.post(
          "/api/trpc/submissions.create",
          { data: sameUrl, headers },
        );
        expect(reissuedResponse.status()).toBe(200);
        expect(unwrap(await reissuedResponse.json())).toMatchObject({
          kind: "created",
          status: "draft",
          id: created.id,
          message: expected[locale].state,
        });

        // Another guest cannot take the URL while that draft can still be
        // confirmed: a typed, localized duplicate.
        const duplicateResponse = await request.post(
          "/api/trpc/submissions.create",
          {
            data: {
              ...sameUrl,
              email: `prompt-24-other-${project}-${locale}@example.invalid`,
            },
            headers,
          },
        );
        expect(duplicateResponse.status()).toBe(200);
        expect(unwrap(await duplicateResponse.json())).toMatchObject({
          kind: "duplicate",
          target: { targetType: "submission", status: "draft" },
          message: expected[locale].duplicate,
        });
      }
    } finally {
      await sql`delete from prepkit_submissions where normalized_url like ${`https://8.8.8.8/prompt-24-${project}-%`}`;
      await sql.end({ timeout: 5 });
    }
  });
});
