import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { locales } from "@/lib/seo/site";
import enMessages from "../../../../../messages/en.json" with { type: "json" };

// `setRequestLocale` is a Server-Components-only API; vitest runs the
// page modules in jsdom (which next-intl treats as a client context),
// so we stub the server hook to a no-op and route `getTranslations` to
// a direct lookup in the locale JSON. The route-level test then exercises
// the real `generateMetadata` logic: key lookup, canonical path, etc.
vi.mock("next-intl/server", async () => {
  return {
    setRequestLocale: () => {},
    getTranslations: async ({
      locale,
      namespace,
    }: {
      locale: string;
      namespace: string;
    }) => {
      const mod = (await import(`../../../../../messages/${locale}.json`)) as {
        default: Record<string, unknown>;
      };
      const ns = namespace
        .split(".")
        .reduce<unknown>(
          (value, key) => (value as Record<string, unknown>)?.[key],
          mod.default,
        ) as Record<string, unknown>;
      const lookup = (key: string) =>
        key
          .split(".")
          .reduce<unknown>(
            (acc, p) => (acc as Record<string, unknown>)?.[p],
            ns,
          ) as string;
      const fn = ((key: string) => lookup(key)) as ((key: string) => string) & {
        raw: (key: string) => unknown;
        rich: (key: string, values?: Record<string, unknown>) => string;
      };
      fn.raw = lookup;
      // Rich text keeps the message's plain text; tag callbacks are not run.
      fn.rich = (key: string) => lookup(key).replace(/<\/?[a-z]+>/g, "");
      return fn;
    },
  };
});

import AupPage, {
  generateMetadata as aupMetadata,
} from "./acceptable-use/page";
import LegalIndexPage, { generateMetadata as indexMetadata } from "./page";
import PrivacyPage, {
  generateMetadata as privacyMetadata,
} from "./privacy/page";
import TermsPage, { generateMetadata as termsMetadata } from "./terms/page";

/**
 * Route-level checks for the legal section: every route returns a localized
 * title, description and canonical, emits structured data on its locale path,
 * and every locale catalog carries the same policies.
 */

const legalMessages = (
  (enMessages as Record<string, unknown>).prepkit as Record<string, unknown>
).legal as Record<string, unknown>;

import { siteConfig } from "@/lib/seo/site";

const expectedSiteUrl = siteConfig.url;

describe("legal routes — generateMetadata", () => {
  const cases = [
    {
      name: "index",
      fn: indexMetadata,
      slug: "/legal",
      titleKey: "ui.title",
      metaDescriptionKey: "ui.metaDescription",
    },
    {
      name: "terms",
      fn: termsMetadata,
      slug: "/legal/terms",
      titleKey: "pages.terms.title",
      metaDescriptionKey: "pages.terms.metaDescription",
    },
    {
      name: "acceptable-use",
      fn: aupMetadata,
      slug: "/legal/acceptable-use",
      titleKey: "pages.acceptable-use.title",
      metaDescriptionKey: "pages.acceptable-use.metaDescription",
    },
    {
      name: "privacy",
      fn: privacyMetadata,
      slug: "/legal/privacy",
      titleKey: "pages.privacy.title",
      metaDescriptionKey: "pages.privacy.metaDescription",
    },
  ] as const;

  for (const c of cases) {
    it(`${c.name}: returns title/description/canonical for en`, async () => {
      const meta = await c.fn({ params: Promise.resolve({ locale: "en" }) });
      expect(meta.title).toEqual({
        absolute: `${get(legalMessages, c.titleKey)} · PrepKit`,
      });
      expect(meta.description).toBe(get(legalMessages, c.metaDescriptionKey));
      // Locale-prefixed: an unprefixed path is not a route and redirects.
      expect(meta.alternates?.canonical).toBe(`/en${c.slug}`);
      // Canonical host must come from siteConfig.url, not be hardcoded
      // here. We don't construct an absolute URL in canonical, so we
      // only assert the path. The host is woven in by the metadata
      // base in the root layout. Smoke-check siteConfig anyway.
      expect(expectedSiteUrl).toMatch(/^https?:\/\//);
    });
  }
});

describe("legal routes — structured data", () => {
  // Every legal route used to ship a BreadcrumbList and nothing else, so the
  // only machine-readable fact about a policy page was its position in the tree.
  const parse = (container: HTMLElement) =>
    Array.from(
      container.querySelectorAll('script[type="application/ld+json"]'),
    ).map((s) => JSON.parse(s.innerHTML.replace(/\\u003c/g, "<")));

  const pages = [
    {
      name: "index",
      Page: LegalIndexPage,
      slug: "/legal",
      titleKey: "ui.title",
    },
    {
      name: "terms",
      Page: TermsPage,
      slug: "/legal/terms",
      titleKey: "pages.terms.title",
    },
    {
      name: "privacy",
      Page: PrivacyPage,
      slug: "/legal/privacy",
      titleKey: "pages.privacy.title",
    },
    {
      name: "acceptable-use",
      Page: AupPage,
      slug: "/legal/acceptable-use",
      titleKey: "pages.acceptable-use.title",
    },
  ] as const;

  for (const { name, Page, slug, titleKey } of pages) {
    it(`${name}: emits a WebPage after the breadcrumb, on the locale path`, async () => {
      const { container, unmount } = render(
        await Page({ params: Promise.resolve({ locale: "en" }) }),
      );
      const blocks = parse(container);
      expect(blocks.map((b) => b["@type"])).toEqual([
        "BreadcrumbList",
        "WebPage",
      ]);

      const page = blocks[1];
      expect(page.url).toBe(`${expectedSiteUrl}/en${slug}`);
      expect(page.name).toBe(get(legalMessages, titleKey));
      expect(page.isPartOf["@type"]).toBe("WebSite");
      unmount();
    });
  }
});

describe("legal i18n — 8-locale parity", () => {
  it.each(locales)("locale %s ships finished policy copy", async (loc) => {
    const mod = (await import(`../../../../../messages/${loc}.json`)) as {
      default: { prepkit: { legal: { pages: Record<string, unknown> } } };
    };
    const legal = mod.default.prepkit.legal;
    expect(Object.keys(legal.pages).sort()).toEqual(
      Object.keys(legalMessages.pages as object).sort(),
    );
    // No draft placeholder may ship in a policy.
    expect(JSON.stringify(legal)).not.toMatch(/@example\.com/);
  });
});

// Tiny helper for dotted key access into the messages tree.
function get(obj: Record<string, unknown>, path: string): string {
  return path
    .split(".")
    .reduce<unknown>(
      (acc, p) => (acc as Record<string, unknown>)[p],
      obj,
    ) as string;
}
