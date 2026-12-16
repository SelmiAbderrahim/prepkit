import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setRequestLocale: vi.fn(),
  metadata: vi.fn((input: Record<string, unknown>) => input),
  listings: vi.fn(),
  guides: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: mocks.setRequestLocale,
  getTranslations:
    async ({ locale, namespace }: { locale: string; namespace: string }) =>
    (key: string) =>
      `${locale}:${namespace}.${key}`,
}));
vi.mock("@/lib/prepkit/metadata", () => ({ prepkitMetadata: mocks.metadata }));
vi.mock("@/lib/prepkit/brand-assets", () => ({
  brandLogoSrc: () => "/brand/prepkit/app.png",
}));
vi.mock("@/server/prepkit/landing", () => ({
  landingDirectorySnapshot: mocks.listings,
  landingStats: async () => ({
    checkedPolicies: 0,
    practiceSessions: 0,
    questions: 0,
    sources: [],
  }),
  landingCompanyPolicies: async () => [],
  publishedGuideHubs: mocks.guides,
}));
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: async () => ({ status: "anonymous", expired: false }),
}));
vi.mock("@/server/prepkit/source-repository", () => ({
  sourceRepository: async () => null,
}));
vi.mock("@/server/auth/social-providers", () => ({
  enabledSocialProviders: () => [],
}));
vi.mock("@/components/prepkit/account/social-sign-in", () => ({
  SocialSignIn: async () => null,
  socialSignInConfig: async () => null,
}));
vi.mock("@/components/prepkit/landing/hero", () => ({
  LandingHero: async ({ locale }: { locale: string }) => (
    <section>
      <h1>{locale} landing</h1>
    </section>
  ),
}));
vi.mock("@/components/prepkit/landing/trust-strip", () => ({
  TrustStrip: async () => <section>trust</section>,
}));
vi.mock("@/components/prepkit/landing/how-it-works", () => ({
  HowItWorks: async () => <section>how</section>,
}));
vi.mock("@/components/prepkit/landing/try-it", () => ({
  TryIt: async () => <section>try it</section>,
}));
vi.mock("@/components/prepkit/landing/bento", () => ({
  BentoSection: async ({ locale }: { locale: string }) => (
    <section>
      <form role="search" action={`/${locale}/search`} />
    </section>
  ),
}));
vi.mock("@/components/prepkit/landing/founder", () => ({
  FounderSection: async () => <section>founder</section>,
}));
vi.mock("@/components/prepkit/landing/final-cta", () => ({
  FinalCta: async () => <section>final</section>,
}));
vi.mock("@/components/prepkit/landing/mobile-cta-bar", () => ({
  MobileCtaBar: () => <div data-mobile-cta />,
}));
vi.mock("@/components/prepkit/landing/faq", () => ({
  landingTopFaqs: async (locale: string) => [
    {
      id: "isFree",
      question: `${locale} question`,
      answer: `${locale} answer`,
    },
  ],
  FaqSection: async ({
    faqs,
  }: { faqs: { question: string; answer: string }[] }) => (
    <dl>
      {faqs.map((faq) => (
        <div key={faq.question}>
          <dt>{faq.question}</dt>
          <dd>{faq.answer}</dd>
        </div>
      ))}
    </dl>
  ),
}));
vi.mock("@/components/seo/json-ld", () => ({
  JsonLd: ({ data }: { data: unknown }) => (
    <script type="application/ld+json">{JSON.stringify(data)}</script>
  ),
}));

import LandingPage, { generateMetadata } from "./page";

const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

async function renderHtml(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listings.mockResolvedValue({
    items: [{ id: "p47", slug: "fixture", title: "Fixture listing" }],
    facets: [],
    total: 1,
  });
  mocks.guides.mockResolvedValue([]);
});

describe("localized landing route", () => {
  it("builds unique locale metadata through the canonical site helper", async () => {
    await generateMetadata(params("en"));
    await generateMetadata(params("ar"));
    expect(mocks.metadata).toHaveBeenNthCalledWith(1, {
      locale: "en",
      path: "/",
      title: "en:prepkit.landing.meta.title",
      description: "en:prepkit.landing.meta.description",
      visibility: "public",
      ogPath: "/og",
      ogAlt: "en:prepkit.landing.meta.ogAlt",
    });
    expect(mocks.metadata).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        locale: "ar",
        title: "ar:prepkit.landing.meta.title",
        description: "ar:prepkit.landing.meta.description",
      }),
    );
    expect(mocks.setRequestLocale).toHaveBeenCalledWith("en");
    expect(mocks.setRequestLocale).toHaveBeenCalledWith("ar");
  });

  it.each(["en", "ar"])(
    "renders one h1 and matching Organization, WebSite SearchAction, FAQ, and ItemList in %s",
    async (locale) => {
      const html = await renderHtml(await LandingPage(params(locale)));
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(html).toContain(`action="/${locale}/search"`);
      const blocks = [
        ...html.matchAll(
          /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
        ),
      ].map((match) => JSON.parse(match[1] ?? "{}"));
      expect(blocks.map((block) => block["@type"])).toEqual([
        "Organization",
        "WebSite",
        "SoftwareApplication",
        "FAQPage",
        "ItemList",
      ]);
      const app = blocks.find(
        (block) => block["@type"] === "SoftwareApplication",
      );
      expect(app.offers).toEqual({
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      });
      const website = blocks.find((block) => block["@type"] === "WebSite");
      expect(website.potentialAction.target.urlTemplate).toContain(
        `/${locale}/search?q={search_term_string}`,
      );
      const faq = blocks.find((block) => block["@type"] === "FAQPage");
      expect(faq.mainEntity[0]).toMatchObject({
        name: `${locale} question`,
        acceptedAnswer: { text: `${locale} answer` },
      });
      const itemList = blocks.find((block) => block["@type"] === "ItemList");
      expect(itemList.itemListElement[0].url).toContain(
        `/${locale}/listings/fixture`,
      );
    },
  );

  it("omits listing structured data when the database read is empty or unavailable", async () => {
    mocks.listings.mockResolvedValueOnce({ items: [], facets: [], total: 0 });
    expect(await renderHtml(await LandingPage(params("en")))).not.toContain(
      '"@type":"ItemList"',
    );
    mocks.listings.mockRejectedValueOnce(new Error("synthetic unavailable"));
    expect(await renderHtml(await LandingPage(params("ar")))).not.toContain(
      '"@type":"ItemList"',
    );
  });
});

describe("explore guides row (content-depth program, 2026-12-10)", () => {
  it.each(["en", "ar"])(
    "links only the published guide hubs, below the fold and without images, in %s",
    async (locale) => {
      mocks.guides.mockResolvedValue([
        { family: "best", pages: 12 },
        { family: "role", pages: 3 },
      ]);
      const html = await renderHtml(await LandingPage(params(locale)));
      const start = html.indexOf('id="pk-landing-guides"');
      expect(start).toBeGreaterThan(-1);
      // After the directory search (bento) and before the FAQ.
      expect(start).toBeGreaterThan(html.indexOf(`action="/${locale}/search"`));
      expect(start).toBeLessThan(html.indexOf("<dl>"));
      const section = html.slice(start, html.indexOf("</section>", start));
      expect(section).toContain(`href="/${locale}/best"`);
      expect(section).toContain(`href="/${locale}/roadmaps"`);
      expect(section).not.toContain(`href="/${locale}/topics"`);
      expect(section).not.toContain(`href="/${locale}/languages"`);
      expect(section).toContain(`${locale}:prepkit.landing.guides.title`);
      expect(section).toContain(`${locale}:prepkit.directory.hubs.best.title`);
      expect(section).not.toContain("<img");
      // The structured data set is unchanged by the row.
      expect(html.match(/application\/ld\+json/g)).toHaveLength(5);
    },
  );

  it("renders no guides row when no hub is published or the read fails", async () => {
    expect(await renderHtml(await LandingPage(params("en")))).not.toContain(
      "pk-landing-guides",
    );
    mocks.guides.mockRejectedValueOnce(new Error("synthetic unavailable"));
    expect(await renderHtml(await LandingPage(params("ar")))).not.toContain(
      "pk-landing-guides",
    );
  });
});
