import { readFileSync } from "node:fs";

import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const catalogs = {
  en: JSON.parse(readFileSync("messages/en.json", "utf8")),
  ar: JSON.parse(readFileSync("messages/ar.json", "utf8")),
} as const;

function lookup(root: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) => (value as Record<string, unknown>)?.[key],
      root,
    );
}

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getNow: async () => new Date("2026-09-29T12:00:00Z"),
  getTimeZone: async () => "UTC",
  getMessages: async ({ locale }: { locale: "en" | "ar" }) => catalogs[locale],
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: "en" | "ar";
    namespace: string;
  }) => {
    const root = lookup(catalogs[locale], namespace);
    const translate = ((key: string) => lookup(root, key) as string) as ((
      key: string,
      values?: Record<string, unknown>,
    ) => string) & {
      raw: (key: string) => unknown;
      rich: (key: string, values?: Record<string, unknown>) => unknown;
    };
    translate.raw = (key: string) => lookup(root, key);
    // Rich text (prompt 71 vendor links) uses the real ICU formatter.
    const { createTranslator } = await import("next-intl");
    translate.rich = createTranslator({
      locale,
      messages: catalogs[locale],
      namespace: namespace as never,
    }).rich as never;
    return translate;
  },
}));

vi.mock("@/lib/env", () => ({
  env: {
    PREPKIT_LEGAL_ENTITY: undefined,
    PREPKIT_LEGAL_ADDRESS: undefined,
    PREPKIT_GOVERNING_LAW: undefined,
    PREPKIT_PRIVACY_EMAIL: undefined,
    PREPKIT_SECURITY_EMAIL: undefined,
    PREPKIT_SUPPORT_EMAIL: undefined,
    PREPKIT_DMCA_AGENT_URL: undefined,
    PREPKIT_SOURCE_REPOSITORY_URL: undefined,
    PREPKIT_HOSTING_PROVIDER: undefined,
    PREPKIT_HOSTING_REGION: undefined,
    PREPKIT_LEGAL_FORM: undefined,
    PREPKIT_LEGAL_REGISTRATION: undefined,
    PREPKIT_LEGAL_COUNTRY: undefined,
    PREPKIT_LEGAL_SHARE_CAPITAL: undefined,
    PREPKIT_LEGAL_SHARE_CAPITAL_CURRENCY: undefined,
  },
}));

import { env } from "@/lib/env";
import {
  LICENSE_REGISTRY,
  SOURCE_REPOSITORY_REGISTRY,
} from "@/lib/prepkit/registries";
import { siteConfig } from "@/lib/seo/site";
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_VERSION,
  legalSlugs,
} from "./../../../lib/prepkit/legal";
import { LegalPage, legalMetadata } from "./page";
import { LegalReportForm } from "./report-form";

describe("server-rendered legal page contract", () => {
  it.each(["en", "ar"] as const)(
    "renders every %s route with dates, version and two JSON-LD blocks",
    async (locale) => {
      for (const slug of legalSlugs) {
        const html = renderToStaticMarkup(await LegalPage({ locale, slug }));
        const page = catalogs[locale].prepkit.legal.pages[slug];
        expect(html, slug).toContain(page.title);
        expect(html, slug).toContain(page.description);
        expect(html, slug).toContain(`dateTime="${LEGAL_EFFECTIVE_DATE}"`);
        expect(html, slug).toContain(LEGAL_VERSION);
        expect(html, slug).toContain('dir="ltr"');
        expect(html.match(/application\/ld\+json/g), slug).toHaveLength(2);
        expect(html, slug).toContain('"@type":"BreadcrumbList"');
        expect(html, slug).toContain('"@type":"WebPage"');
        expect(html, slug).toContain(`/${locale}/legal/${slug}`);
      }
    },
  );

  it.each(["en", "ar"] as const)(
    "emits public metadata, canonical and every locale alternate for %s",
    async (locale) => {
      for (const slug of legalSlugs) {
        const metadata = await legalMetadata(locale, slug);
        const page = catalogs[locale].prepkit.legal.pages[slug];
        expect(metadata.title).toEqual({
          absolute: `${page.title} · PrepKit`,
        });
        expect(metadata.description).toBe(page.metaDescription);
        expect(metadata.alternates?.canonical).toBe(`/${locale}/legal/${slug}`);
        expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual(
          expect.arrayContaining([
            "en",
            "es",
            "fr",
            "de",
            "ar",
            "ru",
            "zh-Hans",
            "ja",
            "x-default",
          ]),
        );
        expect(metadata.openGraph).toMatchObject({
          url: `${siteConfig.url}/${locale}/legal/${slug}`,
        });
        expect(metadata.robots).toMatchObject({ index: true, follow: true });
      }
    },
  );

  it("lists only current service providers on the sub-processors page", async () => {
    for (const locale of ["en", "ar"] as const) {
      const html = renderToStaticMarkup(
        await LegalPage({ locale, slug: "sub-processors" }),
      );
      for (const provider of ["Resend", "Firecrawl"])
        expect(html, provider).toContain(
          `<dt class="font-semibold">${provider}</dt>`,
        );
      expect(html).not.toMatch(/Polar|PostHog|Plausible|Google Analytics/);
    }
  });

  it("never publishes an unfinished-placeholder banner (prompt 62 P0-2)", async () => {
    for (const locale of ["en", "ar"] as const) {
      for (const slug of [undefined, ...legalSlugs]) {
        const html = renderToStaticMarkup(await LegalPage({ locale, slug }));
        expect(html).not.toMatch(
          /Human review required|Not confirmed by the operator|awaiting confirmation/i,
        );
      }
    }
  });

  it("renders contact rows only for configured operator facts and links account privacy", async () => {
    const mutable = env as unknown as Record<string, string | undefined>;
    mutable.PREPKIT_LEGAL_ENTITY = "Fixture Operator Ltd";
    mutable.PREPKIT_PRIVACY_EMAIL = "privacy@example.invalid";
    try {
      render(await LegalPage({ locale: "en", slug: "contact" }));
      expect(screen.getByText("Fixture Operator Ltd")).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "privacy@example.invalid" }),
      ).toHaveAttribute("href", "mailto:privacy@example.invalid");
      // Unset facts are omitted, not labelled.
      expect(screen.queryByText("Governing law")).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Export or delete account data" }),
      ).toHaveAttribute("href", "/en/member/privacy");
    } finally {
      mutable.PREPKIT_LEGAL_ENTITY = undefined;
      mutable.PREPKIT_PRIVACY_EMAIL = undefined;
    }
  });

  it("credits the same maintainer as the homepage on About", async () => {
    render(await LegalPage({ locale: "en", slug: "about" }));
    expect(screen.getByText("Selmi Abderrahim")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "GitHub (opens in a new tab)" }),
    ).toHaveAttribute("href", "https://github.com/SelmiAbderrahim");
  });

  it("keeps every route wrapper server-only", () => {
    for (const file of [
      "src/app/[locale]/(marketing)/legal/page.tsx",
      "src/app/[locale]/(marketing)/legal/[slug]/page.tsx",
      "src/app/[locale]/(marketing)/legal/terms/page.tsx",
      "src/app/[locale]/(marketing)/legal/privacy/page.tsx",
      "src/app/[locale]/(marketing)/legal/acceptable-use/page.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/^\s*["']use client["']/m);
      expect(source, file).toMatch(/generateMetadata/);
    }
  });
});

describe("registry-generated attribution", () => {
  it("renders every registry source with its actual license and class notice", async () => {
    const { container } = render(
      await LegalPage({ locale: "en", slug: "attribution" }),
    );
    const articles = container.querySelectorAll("[data-source-id]");
    expect(articles).toHaveLength(SOURCE_REPOSITORY_REGISTRY.length);
    for (const source of SOURCE_REPOSITORY_REGISTRY) {
      const article = container.querySelector(
        `[data-source-id="${source.id}"]`,
      );
      const license = LICENSE_REGISTRY.find(
        (item) => item.id === source.licenseId,
      );
      expect(article, source.id).not.toBeNull();
      expect(article, source.id).toHaveTextContent(source.ownerName);
      expect(article, source.id).toHaveTextContent(license?.spdxId ?? "");
      if (
        source.classification === "LINK_ONLY" ||
        source.classification === "UNVERIFIED_BLOCKED"
      )
        expect(article, source.id).toHaveTextContent(
          catalogs.en.prepkit.legal.ui.noReproduction,
        );
      if (source.classification === "SHARE_ALIKE_SECTION") {
        expect(source.licenseId).toBe("cc-by-sa-4.0");
        expect(article, source.id).toHaveTextContent(
          catalogs.en.prepkit.legal.ui.shareAlike,
        );
      }
    }
  });
});

describe("takedown target validation", () => {
  it("renders the form only for a recognized UUID target", async () => {
    await expect(
      LegalReportForm({ locale: "en", query: {} }),
    ).resolves.toBeNull();
    await expect(
      LegalReportForm({
        locale: "en",
        query: { targetType: "listing", targetId: "not-a-uuid" },
      }),
    ).resolves.toBeNull();
    await expect(
      LegalReportForm({
        locale: "en",
        query: {
          targetType: "listing",
          targetId: "44000000-0000-4000-8000-000000000001",
        },
      }),
    ).resolves.not.toBeNull();
  });
});
