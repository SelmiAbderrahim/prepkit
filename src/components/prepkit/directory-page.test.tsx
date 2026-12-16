// Prompt 67: change history has its own tests; this renderer test stubs it.
vi.mock("@/server/db/client", () => ({ db: {} }));
vi.mock("@/server/prepkit/company-changes", () => ({
  companyChangeHistory: async () => new Map(),
}));
vi.mock("./company-changes/change-history", () => ({
  CompanyChangeHistory: async () => null,
}));
vi.mock("./study-links", () => ({
  StudyLinks: () => null,
  StudyOrdering: () => null,
}));
vi.mock("@/server/prepkit/study-links", () => ({
  readStudyLinks: async () => [],
  readStudyOrdering: async () => [],
}));
import { readFileSync } from "node:fs";

import { render, screen } from "@testing-library/react";
import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { localeConfigs } from "@/lib/seo/site";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  index: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values?.answer ? `: ${values.answer}` : ""}`,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
// Prompt 66: the hero's client leaves are stubbed; their own specs cover them.
vi.mock("./detail/roadmap-progress", () => ({
  ContinueButton: () => <button type="button">continue</button>,
  // Prompt 68: the path chips render the full-path labels on the server.
  PathChips: ({
    full,
    className,
  }: {
    full: { steps: string; hours: string | null };
    className: string;
  }) => (
    <>
      <li className={className} data-chip="steps">
        {full.steps}
      </li>
      {full.hours !== null ? (
        <li className={className} data-chip="hours">
          {full.hours}
        </li>
      ) : null}
    </>
  ),
}));
vi.mock("./detail/favorite-toggle", () => ({
  FavoriteToggle: ({
    targetType,
    title,
  }: {
    targetType: string;
    title: string;
  }) => (
    <p>
      favorite {targetType} {title}
    </p>
  ),
}));
vi.mock("./detail/report-entry", () => ({
  ReportEntry: ({ targetType }: { targetType: string }) => (
    <p>report {targetType}</p>
  ),
}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  readDirectoryPage: mocks.read,
  directoryIndex: mocks.index,
}));
vi.mock("./listing-card", () => ({
  ListingCard: ({
    listing,
    reason,
  }: {
    listing: { title: string; description: string };
    reason?: string;
  }) => (
    <article data-description={listing.description}>
      {listing.title}
      {reason ? <p>{reason}</p> : null}
    </article>
  ),
}));
vi.mock("./attribution-footer", () => ({
  AttributionFooter: ({ source }: { source: { party: string } }) => (
    <footer>Attribution: {source.party}</footer>
  ),
}));
vi.mock("./notices", () => ({
  AiPolicyNotice: ({
    locale,
    status,
    verification,
    sourceUrl,
    sourceDate,
    lastChecked,
    stale,
  }: {
    locale: string;
    status: string;
    verification: string;
    sourceUrl: string | null;
    sourceDate: string | null;
    lastChecked: string | null;
    stale: boolean;
  }) => (
    <aside
      aria-label={`AI policy ${locale}`}
      data-verification={verification}
      data-last-checked={lastChecked}
      data-stale={stale}
    >
      AI status {status}; source date {sourceDate}
      {sourceUrl ? <a href={sourceUrl}>Policy source</a> : null}
      <p>Recruiter confirmation caveat</p>
    </aside>
  ),
  LicenseNotice: ({ work }: { work: string }) => (
    <aside>Share alike: {work}</aside>
  ),
  SourceLanguageNotice: () => <p>Source content: English</p>,
}));

import {
  DIRECTORY_CARD_LIMIT,
  DirectoryPage,
  directoryMetadata,
} from "./directory-page";

const copy = {
  title: "Synthetic interview guide",
  description: "A deterministic description for metadata and discovery tests.",
  answer: "Start with a focused plan, then practice against explicit evidence.",
  sections: [{ heading: "Plan", body: "Use a deterministic practice plan." }],
  faqs: [
    { question: "Where should I begin?", answer: "Begin with the roadmap." },
    { question: "How should I review?", answer: "Review with evidence." },
  ],
};
const listing = {
  id: "listing-1",
  slug: "fixture-course",
  title: "Synthetic course",
  description: "This body must not enter link-only structured data.",
  url: "https://roadmap.sh/synthetic",
  type: "course",
  difficulty: "beginner",
  priceModel: "free",
  sponsored: false,
  featured: false,
  disclosure: null,
  tags: [],
  license: "mit",
  sourceRepo: "roadmap-sh/roadmap.sh",
  sourceCommit: "abc123",
  lastSynced: "2026-09-26T00:00:00.000Z",
  updatedAt: "2026-09-26T00:00:00.000Z",
  attribution: {
    party: "Fixture listing author",
    sourceUrl: "https://source.example/listing",
  },
};
const question = {
  id: "question-1",
  slug: "fixture-question",
  title: "Synthetic question",
  body: null,
  externalUrl: "https://source.example/question",
  license: "cc-by-sa-4.0",
  sourceRepo: "fixture/questions",
  sourceCommit: "def456",
  lastSynced: "2026-09-26T00:00:00.000Z",
  createdAt: "2026-09-26T00:00:00.000Z",
  updatedAt: "2026-09-26T00:00:00.000Z",
  difficulty: "medium",
  patternId: "trees",
  attribution: {
    party: "Fixture question author",
    sourceUrl: "https://source.example/question",
  },
};
const leaf = {
  id: "node-child",
  title: "Child step",
  directAnswer: "Practice this child step.",
  resources: [] as Array<Record<string, unknown>>,
  children: [],
};
const page = {
  family: "company",
  slug: "fixture",
  editorial: {
    copies: { en: copy, ar: { ...copy, title: "دليل اصطناعي" } },
    listingSlugs: [listing.slug],
    questionSlugs: [question.slug],
    roadmapSlug: "fixture-roadmap",
    companySlug: "fixture-company",
    criteria: "Synthetic review criteria.",
    reviewedAt: "2026-09-26T12:00:00.000Z",
    related: [{ family: "topic", slug: "related-topic" }],
  },
  listings: [listing],
  questions: [question],
  originalQuestions: [] as Array<Record<string, unknown>>,
  roadmap: {
    id: "roadmap-1",
    title: "Synthetic roadmap",
    description: "A synthetic roadmap description.",
    license: "cc-by-sa-4.0",
    origin: "derived",
    sourceRepo: "fixture/roadmap",
    sourceCommit: "ghi789",
    lastSynced: "2026-09-26T00:00:00.000Z",
    createdAt: "2026-09-26T00:00:00.000Z",
    updatedAt: "2026-09-26T00:00:00.000Z",
    attribution: {
      party: "Fixture roadmap author",
      sourceUrl: "https://source.example/roadmap",
    },
    root: {
      id: "node-root",
      title: "Root step",
      directAnswer: "Practice the root step.",
      resources: [] as Array<Record<string, unknown>>,
      children: [leaf],
    },
  },
  company: {
    id: "company-1",
    name: "Synthetic Company",
    allowsAI: "conditional",
    policyStale: false,
    verificationStatus: "verified",
    policySourceUrl: "https://company.example/policy",
    sourcePublishedAt: "2026-09-01T00:00:00.000Z",
    verifiedAt: "2026-09-26T00:00:00.000Z",
    aiPolicyNotes: "Confirm current instructions with the interviewer.",
    interviewProcess: [
      {
        name: "Technical round",
        format: "Remote",
        notes: "Synthetic notes",
        allowsAI: "no",
        sourceUrl: "https://company.example/technical-round",
        sourcePublishedAt: "2026-09-01",
        evidenceStatus: "verified_primary",
        verifiedAt: "2026-09-26",
        roleScope: "Software engineering candidates",
        regionScope: "Global guide",
      },
    ],
  },
  updatedAt: "2026-09-26T12:00:00.000Z",
};
const canonicalRevision = JSON.parse(
  readFileSync("data/prepkit-seed/company-policy-revisions.json", "utf8"),
).rows[0];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.read.mockResolvedValue(page);
  mocks.index.mockResolvedValue([
    page,
    {
      ...page,
      family: "topic",
      slug: "related-topic",
      editorial: { ...page.editorial, related: [] },
    },
  ]);
});

describe("programmatic directory renderer", () => {
  const members = {
    Boundary: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="member-boundary">{children}</div>
    ),
    Actions: ({ targetType, title }: { targetType: string; title: string }) => (
      <p>
        actions {targetType} {title}
      </p>
    ),
    Facts: ({
      facts,
    }: { facts: { label: string; value: React.ReactNode }[] }) => (
      <dl>
        {facts.map((fact) => (
          <div key={fact.label}>
            {fact.label}: {fact.value}
          </div>
        ))}
      </dl>
    ),
    Checklist: ({
      roadmapId,
      hero,
      pathIntro,
      children,
    }: {
      roadmapId: string;
      hero?: React.ReactNode;
      pathIntro?: React.ReactNode;
      children?: React.ReactNode;
    }) => (
      <div>
        {hero}
        <p>checklist {roadmapId}</p>
        {pathIntro}
        {children}
      </div>
    ),
  } as never;

  it("emits the complete raw-HTML answer, FAQ, attribution and JSON-LD contract", async () => {
    const element = await DirectoryPage({
      family: "company",
      params: Promise.resolve({ locale: "en", slug: "fixture" }),
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain("<h1");
    expect(html).toContain(copy.title);
    expect(html).toContain(`prepkit.directory.answerTemplate: ${copy.answer}`);
    expect(html).toContain("Where should I begin?");
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('"@type":"ItemList"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"item":"http://localhost:3000/en/companies"');
    expect(html).toContain('"@type":"Course"');
    expect(html).toContain(
      '"@type":"Course","name":"Synthetic course","url":"https://roadmap.sh/synthetic"',
    );

    render(element);
    expect(
      screen.getByRole("navigation", { name: /breadcrumbs/ }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Synthetic question" }),
    ).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getAllByText(/Share alike/)).toHaveLength(2);
    expect(screen.getAllByText(/Attribution:/)).toHaveLength(2);
    expect(screen.getByText(/AI status conditional/)).toHaveTextContent(
      "2026-09-01",
    );
    expect(
      screen.getByText("Confirm current instructions with the interviewer."),
    ).toBeVisible();
    expect(screen.getByText("Child step")).toBeVisible();
    expect(screen.getByRole("link", { name: copy.title })).toHaveAttribute(
      "href",
      "/en/topics/related-topic",
    );
  });

  it("renders reviewed reasons, 24 full cards, overflow links, and the family hub link", async () => {
    const listings = Array.from(
      { length: DIRECTORY_CARD_LIMIT + 2 },
      (_, index) => ({
        ...listing,
        id: `listing-${index}`,
        slug: `fixture-${index}`,
        title: `Synthetic resource ${index}`,
        type: "article",
      }),
    );
    mocks.read.mockResolvedValue({
      ...page,
      family: "best",
      company: null,
      roadmap: null,
      questions: [],
      listings,
      editorial: {
        ...page.editorial,
        listingSlugs: listings.map((item) => item.slug),
        related: [],
        copies: {
          ...page.editorial.copies,
          en: {
            ...copy,
            listingReasons: Object.fromEntries(
              listings.map((item, index) => [
                item.slug,
                `Reviewed reason ${index}`,
              ]),
            ),
          },
        },
      },
    });
    mocks.index.mockResolvedValue([]);
    render(
      await DirectoryPage({
        family: "best",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
      }),
    );
    expect(screen.getAllByRole("article")).toHaveLength(DIRECTORY_CARD_LIMIT);
    expect(screen.getByText("Reviewed reason 0")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Synthetic resource 24" }),
    ).toHaveAttribute("href", "/en/listings/fixture-24");
    expect(screen.getByText("Reviewed reason 25")).toBeVisible();
    expect(
      screen.getByRole("link", { name: /prepkit\.directory\.allInFamily/ }),
    ).toHaveAttribute("href", "/en/best");
  });

  it("derives localized canonical and OG metadata solely from the configured site URL", async () => {
    const metadata = await directoryMetadata("company", {
      params: Promise.resolve({ locale: "ar", slug: "fixture" }),
    });
    expect(metadata.alternates?.canonical).toMatch(/\/ar\/companies\/fixture$/);
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({
        url: expect.stringMatching(/\/ar\/companies\/fixture\/og$/),
        width: 1200,
        height: 630,
        alt: "دليل اصطناعي",
      }),
    ]);
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "دليل اصطناعي",
    });
  });

  it("404s absent records and absent locale copy in page and metadata paths", async () => {
    mocks.read.mockResolvedValueOnce(null);
    await expect(
      DirectoryPage({
        family: "best",
        params: Promise.resolve({ locale: "en", slug: "missing" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    mocks.read.mockResolvedValueOnce({
      ...page,
      editorial: { ...page.editorial, copies: { en: copy } },
    });
    await expect(
      directoryMetadata("best", {
        params: Promise.resolve({ locale: "ar", slug: "missing-copy" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    mocks.read.mockResolvedValueOnce(null);
    await expect(
      directoryMetadata("best", {
        params: Promise.resolve({ locale: "en", slug: "missing" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    mocks.read.mockResolvedValueOnce({
      ...page,
      editorial: { ...page.editorial, copies: { ar: copy } },
    });
    await expect(
      DirectoryPage({
        family: "best",
        params: Promise.resolve({ locale: "en", slug: "missing-copy" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("omits optional company, roadmap, question and related sections", async () => {
    mocks.read.mockResolvedValue({
      ...page,
      company: null,
      roadmap: null,
      questions: [],
      editorial: { ...page.editorial, related: [] },
    });
    mocks.index.mockResolvedValue([]);
    render(
      await DirectoryPage({
        family: "best",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
      }),
    );
    expect(screen.queryByText(/AI status/)).toBeNull();
    expect(screen.queryByText("Root step")).toBeNull();
    expect(screen.queryByText(/Attribution: Fixture question/)).toBeNull();
  });

  it("renders original roadmaps, non-share-alike questions, and embedded courses", async () => {
    mocks.read.mockResolvedValue({
      ...page,
      roadmap: {
        ...page.roadmap,
        license: "mit",
        origin: "original",
        attribution: { party: null, sourceUrl: null },
      },
      questions: [{ ...question, license: "mit" }],
      listings: [
        {
          ...listing,
          url: "https://fixture.example/course",
          sourceRepo: "fixture/course",
        },
        {
          ...listing,
          id: "listing-2",
          url: "https://fixture.example/link-only-course",
          sourceRepo: "developer-roadmap",
        },
        { ...listing, id: "listing-3", type: "article" },
      ],
    });
    mocks.index.mockResolvedValue([]);
    const html = renderToStaticMarkup(
      await DirectoryPage({
        family: "best",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
      }),
    );
    expect(html).toContain(
      '"description":"This body must not enter link-only structured data."',
    );
    expect(html).not.toContain("Share alike: Synthetic roadmap");
    expect(html).not.toContain("Share alike: Synthetic question");
  });

  it("treats stale and unverified company policy evidence as unknown", async () => {
    mocks.read.mockResolvedValue({
      ...page,
      company: { ...page.company, policyStale: true },
      roadmap: {
        ...page.roadmap,
        attribution: { party: null, sourceUrl: null },
      },
    });
    render(
      await DirectoryPage({
        family: "company",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
      }),
    );
    for (const notice of screen.getAllByText(/AI status unknown/)) {
      expect(notice).toBeVisible();
    }
  });

  it("treats an unverified current company policy as unknown", async () => {
    mocks.read.mockResolvedValue({
      ...page,
      company: { ...page.company, verificationStatus: "unverified" },
    });
    render(
      await DirectoryPage({
        family: "company",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
      }),
    );
    for (const notice of screen.getAllByText(/AI status unknown/)) {
      expect(notice).toBeVisible();
    }
  });

  it("renders round-level source, date, verification, role and region scope publicly", async () => {
    render(
      await DirectoryPage({
        family: "company",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
        members,
      }),
    );
    expect(screen.getByText("Software engineering candidates")).toBeVisible();
    expect(screen.getByText("Global guide")).toBeVisible();
    expect(
      screen
        .getAllByRole("link", { name: "Policy source" })
        .some(
          (link) =>
            link.getAttribute("href") ===
            "https://company.example/technical-round",
        ),
    ).toBe(true);
    const roundNotice = screen.getAllByLabelText("AI policy en")[1];
    expect(roundNotice).toHaveTextContent("source date 2026-09-01");
    expect(roundNotice).toHaveAttribute("data-verification", "verified");
    expect(roundNotice).toHaveAttribute("data-last-checked", "2026-09-26");
    expect(roundNotice).toHaveAttribute("data-stale", "false");
  });

  it.each(["en", "ar"] as const)(
    "renders Canonical's six recorded stages in the %s direction fixture",
    async (locale) => {
      mocks.read.mockResolvedValue({
        ...page,
        editorial: {
          ...page.editorial,
          copies: {
            ...page.editorial.copies,
            [locale]: page.editorial.copies[locale],
          },
        },
        company: {
          ...page.company,
          name: canonicalRevision.company,
          allowsAI: canonicalRevision.allowsAI,
          policyStale: true,
          verificationStatus: "unverified",
          policySourceUrl: canonicalRevision.sourceUrl,
          sourcePublishedAt: canonicalRevision.sourceDate,
          verifiedAt: canonicalRevision.verifiedAt,
          aiPolicyNotes: canonicalRevision.aiPolicyNotes,
          interviewProcess: canonicalRevision.processStages.map(
            (stage: Record<string, unknown>) => ({
              ...stage,
              allowsAI: canonicalRevision.allowsAI,
              evidenceStatus: canonicalRevision.evidenceStatus,
              verifiedAt: canonicalRevision.verifiedAt,
              roleScope: canonicalRevision.roleScope,
              regionScope: canonicalRevision.regionScope,
            }),
          ),
        },
      });
      render(
        <main
          data-testid="locale-shell"
          lang={localeConfigs[locale].tag}
          dir={localeConfigs[locale].dir}
        >
          {
            await DirectoryPage({
              family: "company",
              params: Promise.resolve({ locale, slug: "canonical" }),
            })
          }
        </main>,
      );
      expect(screen.getByTestId("locale-shell")).toHaveAttribute(
        "dir",
        locale === "ar" ? "rtl" : "ltr",
      );
      for (const stage of canonicalRevision.processStages)
        expect(screen.getByText(stage.name)).toBeVisible();
      expect(screen.getAllByLabelText(`AI policy ${locale}`)).toHaveLength(7);
      expect(screen.getAllByText(/AI status unknown/)).toHaveLength(7);
    },
  );

  it.each([
    { evidenceStatus: "unverified", verifiedAt: "2026-10-05" },
    { evidenceStatus: "verified_primary", verifiedAt: "2026-01-01" },
    { sourceUrl: undefined },
  ])(
    "renders incomplete or stale round evidence as unknown",
    async (change) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-05T12:00:00.000Z"));
      try {
        mocks.read.mockResolvedValue({
          ...page,
          company: {
            ...page.company,
            interviewProcess: [
              { ...page.company.interviewProcess[0], ...change },
            ],
          },
        });
        render(
          await DirectoryPage({
            family: "company",
            params: Promise.resolve({ locale: "ar", slug: "fixture" }),
          }),
        );
        const roundNotice = screen.getAllByLabelText("AI policy ar")[1];
        expect(roundNotice).toHaveTextContent("AI status unknown");
        expect(roundNotice).toHaveAttribute("data-stale", "true");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("composes company member actions, policy facts and question-detail links", async () => {
    render(
      await DirectoryPage({
        family: "company",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
        members,
      }),
    );
    expect(screen.getByTestId("member-boundary")).toBeVisible();
    expect(screen.getByText(/actions company/)).toHaveTextContent(
      "Synthetic Company",
    );
    expect(screen.getByText(/detail.facts.aiPolicy/)).toBeVisible();
    expect(screen.getByText(/detail.facts.policyChecked/)).toBeVisible();
    expect(screen.getByText(/detail.facts.rounds/)).toBeVisible();
    expect(screen.getByText(/detail.facts.questions/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: /detail.questionDetails/ }),
    ).toHaveAttribute("href", "/en/questions/fixture-question");
  });

  it("composes roadmap actions, original/derived facts and interactive checklist", async () => {
    mocks.read.mockResolvedValue({ ...page, company: null });
    render(
      await DirectoryPage({
        family: "role",
        params: Promise.resolve({ locale: "ar", slug: "fixture" }),
        members,
      }),
    );
    // Prompt 66: Save sits in the hero beside the primary action; the
    // facts are in "About this roadmap" (closed, still in the HTML).
    const hero = document.querySelector("[data-roadmap-hero]");
    expect(hero).toHaveTextContent("continue");
    expect(screen.getByText(/favorite roadmap/)).toBeVisible();
    expect(screen.getByText(/^checklist/)).toBeVisible();
    expect(screen.getByText(/detail.facts.steps/)).toBeInTheDocument();
    expect(screen.getByText(/originValues.derived/)).toBeInTheDocument();
    expect(screen.getByText(/detail.facts.license/)).toBeInTheDocument();
    expect(screen.getByText(/report roadmap/)).toBeVisible();
    expect(screen.queryByText("Root step")).toBeNull();
  });

  it("makes the step links the reading list and generates the reading paragraphs (prompt 64 P1-3)", async () => {
    const other = { ...listing, id: "listing-2", slug: "role-wide-guide" };
    mocks.read.mockResolvedValue({
      ...page,
      family: "role",
      company: null,
      listings: [listing, other],
      editorial: {
        ...page.editorial,
        copies: {
          ...page.editorial.copies,
          en: {
            ...copy,
            listingReasons: {
              [listing.slug]: "Backs the child step.",
              [other.slug]: "Covers the whole role.",
            },
          },
        },
      },
      roadmap: {
        ...page.roadmap,
        root: {
          ...page.roadmap.root,
          children: [
            {
              ...leaf,
              resources: [
                {
                  id: "r1",
                  resourceType: "listing",
                  slug: listing.slug,
                  title: listing.title,
                  attribution: { party: "Fixture author" },
                },
              ],
            },
            { ...leaf, id: "node-gap", title: "Unread step", resources: [] },
          ],
        },
      },
    });
    const withReasons = {
      ...(members as object),
      Checklist: ({
        root,
        children,
      }: {
        root: { children: { resources: { reason?: string }[] }[] };
        children?: React.ReactNode;
      }) => (
        <div>
          <p>
            checklist reasons{" "}
            {root.children
              .flatMap((node) => node.resources.map((r) => r.reason))
              .join("|")}
          </p>
          {children}
        </div>
      ),
    } as never;
    const { container } = render(
      await DirectoryPage({
        family: "role",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
        members: withReasons,
      }),
    );
    // The step-linked listing carries its "why listed" into the checklist.
    expect(
      screen.getByText("checklist reasons Backs the child step."),
    ).toBeVisible();
    const follows = container.querySelector("[data-reading-follows]");
    expect(follows).toHaveTextContent("prepkit.directory.reading.follows");
    expect(follows).toHaveTextContent("prepkit.directory.reading.extra");
    expect(container.querySelector("[data-reading-gaps]")).toHaveTextContent(
      "prepkit.directory.reading.gapsSome",
    );
    // Only the listing no step links stays in the separate list.
    const list = container.querySelector("[data-directory-resources]");
    expect(list).toHaveTextContent("prepkit.directory.reading.moreReading");
    expect(list?.querySelectorAll("li")).toHaveLength(1);
    expect(list).toHaveTextContent("Covers the whole role.");
    expect(list).not.toHaveTextContent("Backs the child step.");
  });

  it("prints the license texts of step-linked listings when no curated list remains (prompt 65)", async () => {
    const notice =
      "MIT License\n\nCopyright (c) 2020 Fixture Author\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.";
    mocks.read.mockResolvedValue({
      ...page,
      family: "role",
      company: null,
      questions: [],
      listings: [listing],
      roadmap: {
        ...page.roadmap,
        origin: "original",
        root: {
          ...page.roadmap.root,
          children: [
            {
              ...leaf,
              resources: [
                {
                  id: "r1",
                  resourceType: "listing",
                  slug: listing.slug,
                  title: listing.title,
                  license: "mit",
                  attribution: { party: "Fixture Author", notice },
                },
                {
                  id: "r2",
                  resourceType: "listing",
                  slug: "link-only-entry",
                  title: "Link-only entry",
                  license: "non-redistributable",
                  attribution: { party: "Publisher", notice: "" },
                },
              ],
            },
          ],
        },
      },
    });
    const { container } = render(
      await DirectoryPage({
        family: "role",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
        members,
      }),
    );
    // Every curated listing is step-linked, so no separate list renders...
    expect(container.querySelector("[data-directory-resources]")).toBeNull();
    // ...and the page still prints the step listing's notice once.
    const licenses = container.querySelector("[data-page-licenses]");
    expect(licenses).not.toBeNull();
    expect(licenses).toHaveTextContent("Permission is hereby granted");
    expect(licenses).toHaveTextContent("Copyright (c) 2020 Fixture Author");
    expect(licenses?.querySelectorAll("details")).toHaveLength(1);
  });

  it("covers member rendering without an action target and optional roadmap license facts", async () => {
    mocks.read.mockResolvedValue({
      ...page,
      company: null,
      roadmap: null,
      questions: [],
    });
    const empty = render(
      await DirectoryPage({
        family: "best",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
        members,
      }),
    );
    expect(screen.queryByText(/actions/)).toBeNull();
    empty.unmount();

    mocks.read.mockResolvedValue({
      ...page,
      company: null,
      roadmap: {
        ...page.roadmap,
        origin: "original",
        license: "unknown-license",
      },
    });
    const roadmapView = render(
      await DirectoryPage({
        family: "role",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
        members,
      }),
    );
    expect(screen.getByText(/originValues.original/)).toBeInTheDocument();
    expect(
      screen.getByText(/detail.facts.license/).nextElementSibling,
    ).toHaveTextContent("unknown-license");
    roadmapView.unmount();

    mocks.read.mockResolvedValue({
      ...page,
      company: null,
      roadmap: { ...page.roadmap, origin: "original", license: null },
    });
    render(
      await DirectoryPage({
        family: "role",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
        members,
      }),
    );
    expect(screen.queryByText(/detail.facts.license/)).toBeNull();
  });

  it("shows unknown member policy facts for stale and unverified evidence", async () => {
    for (const company of [
      { ...page.company, policyStale: true },
      { ...page.company, verificationStatus: "unverified" },
    ]) {
      mocks.read.mockResolvedValue({ ...page, company });
      const view = render(
        await DirectoryPage({
          family: "company",
          params: Promise.resolve({ locale: "en", slug: "fixture" }),
          members,
        }),
      );
      expect(screen.getByText(/companies.allowsAI.unknown/)).toBeVisible();
      view.unmount();
    }
  });
  it("renders selected PrepKit originals with the label on topic pages only (2026-12-09)", async () => {
    const original = {
      id: "oq-1",
      slug: "trees-balance-check",
      kind: "concept",
      topicId: "trees",
      patternId: "trees",
      languageId: null,
      difficulty: "hard",
      titles: { en: "Check whether a tree is balanced", ar: "عنوان" },
      reviewedAt: "2026-12-09T00:00:00.000Z",
      updatedAt: "2026-12-09T00:00:00.000Z",
    };
    mocks.read.mockResolvedValue({
      ...page,
      family: "topic",
      company: null,
      roadmap: null,
      originalQuestions: [original],
    });
    const view = render(
      await DirectoryPage({
        family: "topic",
        params: Promise.resolve({ locale: "en", slug: "trees" }),
      }),
    );
    expect(
      screen.getByRole("heading", {
        name: "prepkit.originalQuestions.directory.heading",
      }),
    ).toBeVisible();
    expect(screen.getByText("prepkit.originalQuestions.label")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Check whether a tree is balanced" }),
    ).toHaveAttribute("href", "/en/questions/practice/trees-balance-check");
    expect(
      screen.getByText("prepkit.originalQuestions.difficultyEstimate"),
    ).toBeVisible();
    // Reference questions link to the internal page for every visitor.
    expect(
      screen.getByRole("link", { name: /questionDetails/ }),
    ).toHaveAttribute("href", "/en/questions/fixture-question");
    expect(
      screen.getByText("prepkit.registries.difficultyLevels.medium"),
    ).toBeVisible();
    expect(screen.getByText("prepkit.registries.topics.trees")).toBeVisible();
    // Internal, English-only selection criteria stay off the public page.
    expect(screen.queryByText("Synthetic review criteria.")).toBeNull();
    view.unmount();

    // A company page never renders originals, even if data were present.
    mocks.read.mockResolvedValue({ ...page, originalQuestions: [original] });
    render(
      await DirectoryPage({
        family: "company",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
      }),
    );
    expect(screen.queryByText("prepkit.originalQuestions.label")).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Check whether a tree is balanced" }),
    ).toBeNull();
  });

  it("does not use h2 headings inside the company round list", async () => {
    const html = renderToStaticMarkup(
      await DirectoryPage({
        family: "company",
        params: Promise.resolve({ locale: "en", slug: "fixture" }),
      }),
    );
    for (const list of html.match(/<ol[^>]*>[\s\S]*?<\/ol>/g) ?? [])
      expect(list).not.toMatch(/<h2/);
  });
});
