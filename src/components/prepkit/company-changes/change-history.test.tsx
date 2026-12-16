import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/../messages/ar.json";
import en from "@/../messages/en.json";

const catalogs = { en, ar } as const;
vi.mock("next-intl/server", () => ({
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: "en" | "ar";
    namespace: string;
  }) =>
    createTranslator({
      locale,
      messages: catalogs[locale],
      namespace,
    } as never),
}));

import type { PublicCompanyChange } from "@/server/prepkit/company-changes";

import { CompanyChangeHistory } from "./change-history";

const change = (
  over: Partial<PublicCompanyChange> = {},
): PublicCompanyChange => ({
  id: "67000000-0000-4000-8000-00000000c0a1",
  companySlug: "change-co",
  companyName: "Change Co",
  field: "allowsAI",
  oldValue: "some_rounds",
  newValue: "no",
  sourceUrl: "https://example.com/careers/ai",
  sourceDate: "2026-12-10",
  recordedAt: "2026-12-11T09:00:00.000Z",
  publishedAt: "2026-12-12T09:00:00.000Z",
  note: "The careers page now forbids AI tools in live rounds.",
  noteLocale: "en",
  minor: false,
  ...over,
});

async function html(
  locale: "en" | "ar",
  changes: PublicCompanyChange[],
  showCompany = false,
) {
  return renderToStaticMarkup(
    await CompanyChangeHistory({ locale, changes, showCompany }),
  );
}

describe("company change history (prompt 67 C.5)", () => {
  it("is a disclosure in the server HTML with localized fields and values", async () => {
    const out = await html("en", [
      change(),
      change({
        id: "x2",
        field: "sourcePublishedAt",
        oldValue: "2026-06-01",
        newValue: "2026-12-10",
        minor: true,
      }),
    ]);
    expect(out).toMatch(/^<details/);
    expect(out).toContain("Change history (2 changes)");
    expect(out).toContain("AI use in interviews");
    // Values are isolated (U+2068/U+2069) so a URL keeps its direction in RTL.
    expect(out).toContain(
      "From \u2068Allowed in some rounds\u2069 to \u2068Not allowed\u2069",
    );
    expect(out).toContain('href="https://example.com/careers/ai"');
    expect(out).toContain("Minor");
    expect(out).not.toMatch(/[–—]/);
  });

  it("keeps the note in its source language with lang and a notice elsewhere", async () => {
    const out = await html("ar", [change()]);
    expect(out).toContain('<span lang="en" dir="auto">The careers page');
    expect(out).toContain("English");
    expect(await html("en", [change()])).not.toContain("This note is in");
  });

  it("renders nothing without changes, and a flat list with company names site-wide", async () => {
    expect(await html("en", [])).toBe("");
    const out = await html("en", [change()], true);
    expect(out).not.toContain("<details");
    expect(out).toContain("Change Co");
    expect(out).toContain('id="change-67000000-0000-4000-8000-00000000c0a1"');
  });
});
