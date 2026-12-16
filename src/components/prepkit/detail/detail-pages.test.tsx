vi.mock("@/server/prepkit/study-links", () => ({
  readStudyLinks: async () => [],
  readStudyOrdering: async () => [],
}));
// 3x prompt 14: detail pages link back to approved directory pages.
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: async () => [],
}));
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listing: vi.fn(),
  question: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: ComponentPropsWithoutRef<"a"> & { prefetch?: boolean }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/server/prepkit/detail-pages", () => ({
  readListingDetail: mocks.listing,
  readQuestionDetail: mocks.question,
}));
vi.mock("./member-boundary", () => ({
  MemberActionsBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("./favorite-toggle", () => ({
  FavoriteToggle: () => <button type="button">save</button>,
}));
vi.mock("./guest-sync-offer", () => ({ GuestSyncOffer: () => <p>sync</p> }));
vi.mock("./guest-only", () => ({
  GuestOnly: ({ children }: { children: ReactNode }) => (
    <div data-guest-only>{children}</div>
  ),
}));
vi.mock("./add-to-roadmap", () => ({
  AddToRoadmap: ({ roadmaps }: { roadmaps: unknown[] }) => (
    <p data-add-to-roadmap>{roadmaps.length}</p>
  ),
}));
vi.mock("@/server/prepkit/roadmap-pages", () => ({
  readRoadmapIndex: async () => ({
    items: [{ id: "r1", title: "Roadmap", href: "/roadmaps/r1" }],
  }),
}));
vi.mock("./report-entry", () => ({
  ReportEntry: () => <button type="button">report</button>,
}));
vi.mock("./upvote-button", () => ({
  UpvoteButton: () => <button type="button">upvote</button>,
}));

import { DetailActions, PracticeLink } from "./detail-parts";
import {
  ListingDetailPage,
  isLinkOnlyListing,
  listingDetailMetadata,
} from "./listing-detail";
import { QuestionDetailPage, questionDetailMetadata } from "./question-detail";

async function renderHtml(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

const attribution = {
  sourceUrl: "https://example.invalid/source",
  party: "Synthetic Publisher",
  notice: "Synthetic notice",
  modificationNote: "Adapted for testing.",
};

function listing(overrides: Record<string, unknown> = {}) {
  return {
    listing: {
      id: "34000000-0000-4000-8000-000000000010",
      slug: "synthetic-listing",
      title: "Synthetic listing",
      description: "Synthetic licensed description.",
      url: "https://example.invalid/listing",
      type: "course",
      difficulty: "medium",
      priceModel: "paid",
      priceMinor: 1299,
      currency: "USD",
      featured: false,
      sponsored: true,
      disclosure: "Synthetic sponsorship disclosure.",
      sourceRepo: "fixture/source",
      sourceCommit: "abcdef0123456789abcdef0123456789abcdef01",
      license: "cc-by-sa-4.0",
      lastSynced: "2026-09-27T00:00:00.000Z",
      contentMode: "derived",
      attribution,
      categories: ["algorithms"],
      tags: ["arrays"],
      roles: ["software-engineer"],
      languages: ["typescript"],
      upvotes: 4,
      ...overrides,
    },
    related: [{ slug: "related", title: "Related synthetic listing" }],
    parents: [{ path: "/best/synthetic", titles: { en: "Synthetic parent" } }],
  };
}

function question(overrides: Record<string, unknown> = {}) {
  return {
    question: {
      id: "34000000-0000-4000-8000-000000000020",
      slug: "synthetic-question",
      title: "Synthetic question",
      body: "THIS BODY MUST NEVER RENDER",
      externalUrl: "https://example.invalid/question",
      topicId: "arrays",
      patternId: "two_pointers",
      difficulty: "medium",
      listMemberships: ["blind_75", "custom_list"],
      license: "cc-by-sa-4.0",
      sourceRepo: "fixture/questions",
      sourceCommit: "1234567890abcdef1234567890abcdef12345678",
      lastSynced: new Date("2026-09-27T00:00:00.000Z"),
      attribution,
      ...overrides,
    },
    related: [{ slug: "related-question", title: "Related question" }],
    parents: [{ path: "/topics/arrays", titles: { en: "Array questions" } }],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listing.mockResolvedValue(listing());
  mocks.question.mockResolvedValue(question());
});

describe("listing detail composition", () => {
  it("renders unknown facts without turning the collection curator into a publisher", async () => {
    mocks.listing.mockResolvedValue(
      listing({
        publisher: null,
        type: "unknown",
        difficulty: "unknown",
        priceModel: "unknown",
        priceMinor: null,
        currency: null,
      }),
    );
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(html).toContain("prepkit.registries.listingTypes.unknown");
    // Content-depth 2026-12-10: an unstated level is left out, never shown
    // as "Unknown" or a default such as "Medium".
    expect(html).not.toContain("prepkit.registries.difficultyLevels.unknown");
    expect(html).not.toContain("prepkit.detail.facts.difficulty");
    // P3.11: an unrecorded publisher is left out, not shown as "Unknown".
    expect(html).not.toContain("prepkit.detail.facts.publisher");
    expect(html).toContain("Synthetic Publisher"); // Attribution remains public.
    // P1-28: no template "How to use it" / "Common questions" boilerplate.
    expect(html).not.toContain("prepkit.detail.sections.steps");
    expect(html).not.toContain("prepkit.detail.sections.faq");
    expect(html).not.toContain('"@type":"FAQPage"');
    expect(html).not.toContain("$0.00");
  });

  it("derives the publisher from the source author only when the source is the work (P1-28)", async () => {
    // A handbook page: the attribution party wrote the listed work.
    mocks.listing.mockResolvedValue(
      listing({
        publisher: null,
        url: "https://www.techinterviewhandbook.org/system-design/",
        sourceRepo: "tech-interview-handbook",
        license: "mit",
        languages: [],
        attribution: { ...attribution, party: "Yangshun Tay" },
      }),
    );
    const own = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(own).toMatch(
      /prepkit\.detail\.facts\.publisher<\/dt><dd[^>]*><span dir="auto">Yangshun Tay</,
    );
    // Empty facts are left out instead of "None listed" / "Unknown".
    expect(own).not.toContain("prepkit.detail.facts.languages");
    expect(own).not.toContain("prepkit.detail.facts.none");
    expect(own).not.toContain("prepkit.detail.facts.unknown");
    // A collection's curator is never shown as the publisher.
    mocks.listing.mockResolvedValue(
      listing({
        publisher: null,
        url: "https://example.invalid/book",
        sourceRepo: "free-programming-books",
        license: "cc-by-4.0",
        attribution: { ...attribution, party: "Free Ebook Foundation" },
      }),
    );
    const collection = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(collection).not.toContain("prepkit.detail.facts.publisher");
    // A recorded publisher always wins.
    mocks.listing.mockResolvedValue(listing({ publisher: "Recorded Press" }));
    const recorded = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(recorded).toContain("Recorded Press");
  });

  it("puts facts, actions and one source and license block in a rail, with one copyright link (P1-29)", async () => {
    mocks.listing.mockResolvedValue(
      listing({ license: "mit", sponsored: false, disclosure: null }),
    );
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    const rail = html.slice(
      html.indexOf("data-listing-rail"),
      html.indexOf("</aside>"),
    );
    expect(rail).toContain('id="key-facts"');
    expect(rail).toContain(">save<");
    expect(rail).toContain(">upvote<");
    expect(rail).toContain('id="source"');
    // The license is named once on the page (no Key facts row, no repeat
    // in the notice summary).
    expect(html.match(/MIT License/g)).toHaveLength(1);
    expect(html).not.toContain("prepkit.detail.facts.license");
    expect(html).toContain("prepkit.attribution.noticeText");
    // One copyright link, prefilled for this listing.
    expect(html.match(/\/en\/legal\/takedown/g)).toHaveLength(1);
    expect(html).toMatch(
      /\/en\/legal\/takedown\?targetType=listing(?:&amp;|&)targetId=34000000-0000-4000-8000-000000000010/,
    );
    // The direct answer is the source description, not a template line.
    expect(html).toMatch(
      /data-directory-answer="true"[^>]*>Synthetic licensed description\.</,
    );
    // The newsletter box is offered to visitors only.
    expect(html).toContain("data-guest-only");
  });
  it("links company and roadmap actions into practice with bounded prefills", async () => {
    const company = await renderHtml(
      await DetailActions({
        locale: "en",
        targetType: "company",
        targetId: "synthetic-company",
        title: "Synthetic Company",
      }),
    );
    // Prompt 64 P0-5: roadmap pages build their own practice link from
    // registry ids; the generic actions never send a title as the role.
    const roadmapActions = await renderHtml(
      await DetailActions({
        locale: "ar",
        targetType: "roadmap",
        targetId: "synthetic-roadmap",
        title: "Backend Engineer",
      }),
    );
    const roadmap = await renderHtml(
      await PracticeLink({
        locale: "ar",
        target: {
          kind: "roadmap",
          roleId: "backend-engineer",
          topicId: "system-design",
        },
      }),
    );
    expect(company).toContain(
      "/en/member/interviews?company=synthetic-company",
    );
    expect(roadmapActions).not.toContain("/member/interviews");
    expect(roadmap).toContain(
      "/ar/member/interviews?track=system-design&amp;role=backend-engineer",
    );
    expect(company).toContain("prepkit.practice.title");
    expect(roadmap).toContain("prepkit.practice.title");
  });

  it("names the rights form link differently from the inline report control", async () => {
    // Prompt 58 (D35, from prompt 43): the takedown link reused the inline
    // report button's label, so two adjacent controls with one name opened
    // two different flows.
    const html = await renderHtml(
      await DetailActions({
        locale: "en",
        targetType: "listing",
        targetId: "synthetic-listing",
        title: "Synthetic listing",
      }),
    );
    expect(html).toMatch(
      /href="\/en\/legal\/takedown\?targetType=listing(?:&amp;|&)targetId=synthetic-listing"[^>]*>(?:<!-- -->)?prepkit\.legal\.ui\.copyright</,
    );
    expect(html).not.toContain("prepkit.detail.actions.report.open");
  });

  it("renders structured sections, share-alike content, facts and full attribution", async () => {
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(html).toContain("Synthetic licensed description.");
    expect(html).toContain(
      'aria-label="prepkit.ui.licenseNotice.shareAlikeTitle"',
    );
    expect(html).toContain("Synthetic sponsorship disclosure.");
    expect(html).toContain("$12.99");
    expect(html).toContain("Synthetic parent");
    expect(html).not.toContain("Related synthetic listing");
    expect(html).toContain("abcdef012345");
    expect(html).toContain("fixture/source");
    expect(html).toContain('dateTime="2026-09-27T00:00:00.000Z"');
    expect(html).toContain('"@type":"Course"');
    expect(html).toContain('"description":"Synthetic licensed description."');
  });

  it("renders link-only as an outbound card without description or JSON-LD copy", async () => {
    mocks.listing.mockResolvedValue(
      listing({
        url: "https://roadmap.sh/synthetic",
        sourceRepo: "developer-roadmap",
        license: "non-redistributable",
        description: "LINK ONLY BODY MUST NOT RENDER",
        sponsored: false,
        disclosure: null,
        priceModel: "mystery",
        priceMinor: null,
        currency: null,
        categories: [],
        tags: [],
        roles: [],
        languages: [],
      }),
    );
    const data = await mocks.listing();
    expect(isLinkOnlyListing(data.listing)).toBe(true);
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "ar", slug: "synthetic-listing" }),
      }),
    );
    expect(html).not.toContain("LINK ONLY BODY MUST NOT RENDER");
    expect(html).not.toContain(
      '"description":"LINK ONLY BODY MUST NOT RENDER"',
    );
    expect(html).toContain("prepkit.attribution.linkOnlyNotice");
    expect(html).not.toContain("Synthetic sponsorship disclosure.");
  });

  it("uses utility metadata for link-only, public metadata otherwise, and 404s missing slugs", async () => {
    await expect(
      listingDetailMetadata({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    ).resolves.toMatchObject({ robots: { index: true, follow: true } });
    mocks.listing.mockResolvedValue(listing({ url: "https://roadmap.sh/x" }));
    await expect(
      listingDetailMetadata({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    ).resolves.toMatchObject({ robots: { index: false, follow: true } });
    mocks.listing.mockResolvedValue(null);
    await expect(
      listingDetailMetadata({
        params: Promise.resolve({ locale: "en", slug: "missing" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(
      ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "missing" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("covers unsafe URLs, unknown registries, empty relations, original content, and missing optional price fields", async () => {
    const data = listing({
      url: "not a URL",
      type: "resource",
      priceModel: "free",
      priceMinor: 0,
      currency: null,
      sponsored: true,
      disclosure: null,
      license: "unknown-license",
      categories: ["unknown-category"],
      tags: [],
      roles: [],
      languages: [],
    });
    data.related = [];
    data.parents = [{ path: "/best/fallback", titles: {} as { en: string } }];
    mocks.listing.mockResolvedValue(data);
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "ar", slug: "synthetic-listing" }),
      }),
    );
    expect(html).not.toContain('href="not a URL"');
    expect(html).not.toContain('"@type":"Course"');
    expect(html).toContain("/best/fallback");
    expect(html).toContain("unknown-license");
    expect(html).not.toContain("prepkit.detail.sections.related");
  });

  it("uses the currency fallback exponent when the formatter omits it", async () => {
    const original = Intl.NumberFormat;
    vi.spyOn(Intl, "NumberFormat").mockImplementation(
      () =>
        ({
          format: (value: number) => `USD ${value}`,
          resolvedOptions: () => ({ maximumFractionDigits: undefined }),
        }) as Intl.NumberFormat,
    );
    mocks.listing.mockResolvedValue(
      listing({ priceMinor: 1234, currency: "USD" }),
    );
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(html).toContain("USD 12.34");
    vi.mocked(Intl.NumberFormat).mockRestore();
    expect(Intl.NumberFormat).toBe(original);
  });

  it("suppresses a syntactically valid non-http outbound URL", async () => {
    mocks.listing.mockResolvedValue(
      listing({ url: "javascript:unsafe", type: "resource" }),
    );
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(html).not.toContain('href="javascript:unsafe"');
  });
});

describe("listing editorial overview (prompt 60)", () => {
  const hash = "d".repeat(64);
  const copy = (locale: string) => ({
    summary: `${locale} summary of how to prepare structured behavioral stories from real projects.`,
    coverage: [`${locale} coverage item one`, `${locale} coverage item two`],
    practice: `${locale} practice advice using your own experience.`,
    limitations: `${locale} limitation note about scope.`,
    access: `${locale} access note.`,
  });
  const editorial = (sourceContentHash = hash) => ({
    version: 1,
    reviewedAt: "2026-10-02T09:00:00.000Z",
    sourceContentHash,
    levels: ["early-career"],
    format: "guide",
    locales: Object.fromEntries(
      ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"].map((l) => [l, copy(l)]),
    ),
    evidence: [
      {
        claim: "summary",
        path: "apps/website/contents/behavioral-interview.md",
        sha256: "b".repeat(64),
        locator: "front matter",
      },
    ],
  });
  const withEditorial = (sourceContentHash = hash) =>
    listing({
      license: "mit",
      sponsored: false,
      disclosure: null,
      attribution: { ...attribution, contentHash: hash },
      editorial: editorial(sourceContentHash),
    });

  it("renders the localized overview beside, not instead of, the licensed description", async () => {
    mocks.listing.mockResolvedValue(withEditorial());
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "ar", slug: "synthetic-listing" }),
      }),
    );
    expect(html).toContain("data-listing-editorial");
    expect(html).toContain("ar summary of how to prepare");
    expect(html).toContain("ar coverage item two");
    expect(html).toContain("prepkit.detail.editorial.practiceNote");
    expect(html).toContain("prepkit.detail.editorial.levels.early-career");
    expect(html).toContain("Synthetic licensed description.");
    expect(html).toMatch(/<bdi dir="ltr" lang="en"[^>]*>apps\/website/);
    const metadata = await listingDetailMetadata({
      params: Promise.resolve({ locale: "ja", slug: "synthetic-listing" }),
    });
    expect(metadata.description).toBe(
      "ja summary of how to prepare structured behavioral stories from real projects.",
    );
  });

  it.each([
    "free-programming-books",
    "awesome-go",
    "awesome-python",
    "awesome-rust",
  ])(
    "renders %s metadata as facts and excludes its old narrative from metadata",
    async (sourceRepo) => {
      const data = withEditorial();
      data.listing.sourceRepo = sourceRepo;
      mocks.listing.mockResolvedValue(data);
      const props = {
        params: Promise.resolve({ locale: "ar", slug: "synthetic-listing" }),
      };
      const html = await renderHtml(await ListingDetailPage(props));
      expect(html).toContain("data-metadata-only-editorial");
      expect(html).toContain("prepkit.detail.editorial.metadataNotice");
      expect(html).not.toContain("data-listing-editorial");
      expect(html).not.toContain("ar summary of how to prepare");
      expect(html.match(/id="key-facts"/g)).toHaveLength(1);
      expect((await listingDetailMetadata(props)).description).not.toContain(
        "summary of how to prepare",
      );
    },
  );

  it("shows a source-stated level as a key fact", async () => {
    mocks.listing.mockResolvedValue(listing({ difficulty: "easy" }));
    const html = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(html).toContain("prepkit.detail.facts.difficulty");
    expect(html).toContain("prepkit.registries.difficultyLevels.easy");
  });

  it.each([
    "free-programming-books",
    "awesome-go",
    "awesome-python",
    "awesome-rust",
  ])(
    "keeps a thin %s page public and attributed but noindex, follow (content-depth)",
    async (sourceRepo) => {
      // Stored narrative does not count: metadata-only pages never render it.
      const data = withEditorial();
      data.listing.sourceRepo = sourceRepo;
      mocks.listing.mockResolvedValue(data);
      const props = {
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      };
      await expect(listingDetailMetadata(props)).resolves.toMatchObject({
        robots: { index: false, follow: true },
      });
      const html = await renderHtml(await ListingDetailPage(props));
      expect(html).toContain("data-metadata-only-editorial");
      expect(html).toContain("Synthetic Publisher");
      expect(html).toContain("Synthetic notice");
    },
  );

  it("omits editorial that no longer matches the source record or a link-only listing", async () => {
    mocks.listing.mockResolvedValue(withEditorial("e".repeat(64)));
    const stale = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(stale).not.toContain("data-listing-editorial");
    mocks.listing.mockResolvedValue({
      ...withEditorial(),
      listing: {
        ...withEditorial().listing,
        url: "https://roadmap.sh/backend",
      },
    });
    const linkOnly = await renderHtml(
      await ListingDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-listing" }),
      }),
    );
    expect(linkOnly).not.toContain("data-listing-editorial");
  });
});

describe("question detail composition", () => {
  it.each(["en", "ar"] as const)(
    "renders the %s PrepKit-labeled pattern guide without question body text",
    async (locale) => {
      mocks.question.mockResolvedValue(question({ patternId: "arrays" }));
      const html = await renderHtml(
        await QuestionDetailPage({
          params: Promise.resolve({ locale, slug: "synthetic-question" }),
        }),
      );

      expect(html).toContain('id="pattern-guide"');
      expect(html).toContain("prepkit.detail.question.patternGuide.heading");
      expect(html).toContain("prepkit.detail.question.patternGuide.label");
      expect(html).toContain("prepkit.questionPatternGuides.arrays.what");
      expect(html).toContain("prepkit.questionPatternGuides.arrays.when");
      expect(html).toContain("prepkit.questionPatternGuides.arrays.pitfalls");
      expect(html).not.toContain("THIS BODY MUST NEVER RENDER");
    },
  );

  it("omits the pattern guide when no reviewed PrepKit explanation exists", async () => {
    mocks.question.mockResolvedValue(
      question({ patternId: "unreviewed-pattern" }),
    );
    const html = await renderHtml(
      await QuestionDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-question" }),
      }),
    );

    expect(html).not.toContain('id="pattern-guide"');
    expect(html).not.toContain(
      "prepkit.questionPatternGuides.unreviewed-pattern",
    );
  });

  it("renders reference-only structured sections and complete attribution", async () => {
    const html = await renderHtml(
      await QuestionDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-question" }),
      }),
    );
    expect(html).not.toContain("THIS BODY MUST NEVER RENDER");
    expect(html).toContain("Blind 75, custom_list");
    expect(html).toContain("example.invalid");
    expect(html).toContain("1234567890ab");
    expect(html).toContain("fixture/questions");
    expect(html).toContain("Related question");
    expect(html).toContain("prepkit.attribution.shareAlikeNotice");
  });

  it("practices in PrepKit and keeps the original as a separate external link (prompt 61)", async () => {
    // Before prompt 61 the only "Practice" action opened the external original.
    const html = await renderHtml(
      await QuestionDetailPage({
        params: Promise.resolve({ locale: "en", slug: "synthetic-question" }),
      }),
    );
    expect(html).toContain(
      'href="/en/member/interviews?mode=technical&amp;question=synthetic-question"',
    );
    expect(html).toContain("prepkit.detail.question.practiceHere");
    expect(html).toContain('href="https://example.invalid/question"');
    expect(html).toContain("prepkit.detail.question.practice");
    mocks.question.mockResolvedValue(question({ topicId: "ai-coding" }));
    const unmapped = await renderHtml(
      await QuestionDetailPage({
        params: Promise.resolve({ locale: "ar", slug: "synthetic-question" }),
      }),
    );
    // An unmapped topic still hands off; the practice page shows the picker.
    expect(unmapped).toContain(
      'href="/ar/member/interviews?question=synthetic-question"',
    );
  });

  it("handles no memberships, invalid external URL, no related list, metadata and missing data", async () => {
    mocks.question.mockResolvedValue(
      question({
        externalUrl: "javascript:bad",
        listMemberships: [],
        license: "mit",
      }),
    );
    const current = await mocks.question();
    current.related = [];
    mocks.question.mockResolvedValue(current);
    const html = await renderHtml(
      await QuestionDetailPage({
        params: Promise.resolve({ locale: "ar", slug: "synthetic-question" }),
      }),
    );
    expect(html).toContain("prepkit.detail.facts.none");
    expect(html).not.toContain("prepkit.detail.sections.relatedQuestions");
    await expect(
      questionDetailMetadata({
        params: Promise.resolve({ locale: "ar", slug: "synthetic-question" }),
      }),
    ).resolves.toMatchObject({ robots: { index: false, follow: true } });
    mocks.question.mockResolvedValue(null);
    await expect(
      questionDetailMetadata({
        params: Promise.resolve({ locale: "en", slug: "missing" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(
      QuestionDetailPage({
        params: Promise.resolve({ locale: "en", slug: "missing" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("uses path and raw-license fallbacks and supports missing sync evidence", async () => {
    const data = question({
      license: "unknown-license",
      lastSynced: null,
      externalUrl: "not a URL",
    });
    data.parents = [{ path: "/topics/fallback", titles: {} as { en: string } }];
    mocks.question.mockResolvedValue(data);
    const html = await renderHtml(
      await QuestionDetailPage({
        params: Promise.resolve({ locale: "ar", slug: "synthetic-question" }),
      }),
    );
    expect(html).toContain("/topics/fallback");
    expect(html).toContain("unknown-license");
    expect(html).not.toContain('href="not a URL"');
  });
});
