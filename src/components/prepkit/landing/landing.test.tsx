import { fireEvent, render, screen, within } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  LANDING_TOP_FAQ_IDS,
  type LandingCompanyPolicy,
} from "@/lib/prepkit/landing";
import type { LandingDirectorySnapshot } from "@/server/prepkit/landing";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  member: false,
}));

// Prompt 70 P1-2: the server renders the visitor's page for everyone; the
// member's actions come from the session after hydration.
vi.mock("../detail/use-member", () => ({
  useMemberMode: () => (mocks.member ? "member" : "guest"),
}));
beforeEach(() => {
  mocks.member = false;
});
vi.mock("../account/account-messages", () => ({
  AccountMessages: ({ children }: { children: React.ReactNode }) => children,
}));
/** Keys render as `namespace.key {values}`; rich tags wrap their chunk. */
vi.mock("next-intl/server", () => ({
  getTranslations: async ({ namespace }: { namespace: string }) => {
    const t = (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`;
    t.rich = (
      key: string,
      tags: Record<string, (chunks: React.ReactNode) => React.ReactNode>,
    ) => (
      <>
        {`${namespace}.${key} `}
        {Object.entries(tags).map(([tag, wrap]) => (
          <span key={tag}>{wrap(`${tag}-chunk`)}</span>
        ))}
      </>
    );
    return t;
  },
}));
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
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: async () => ({ status: "member", userId: "member-1" }),
}));
vi.mock("../instant-search", () => ({
  InstantSearch: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="instant-search">{children}</div>
  ),
}));
vi.mock("../search-bar", () => ({
  SearchBar: ({ locale, id }: { locale: string; id: string }) => (
    <form role="search" action={`/${locale}/search`}>
      <input id={`${id}-q`} />
    </form>
  ),
}));
vi.mock("../attribution-footer", () => ({
  AttributionFooter: async ({
    source,
  }: {
    source: { license: string; party: string };
  }) => <footer data-license={source.license}>{source.party}</footer>,
}));
vi.mock("../legal/links", () => ({
  LegalLinks: ({ locale, slugs }: { locale: string; slugs: string[] }) => (
    <nav>
      {slugs.map((slug) => (
        <a key={slug} href={`/${locale}/legal/${slug}`}>
          {slug}
        </a>
      ))}
    </nav>
  ),
}));

import { BentoSection } from "./bento";
import { FaqSection, landingFaqs, landingTopFaqs } from "./faq";
import { FinalCta } from "./final-cta";
import { FounderSection } from "./founder";
import { LandingHero } from "./hero";
import { HowItWorks } from "./how-it-works";
import { PageIntro } from "./page-intro";
import { SampleReport } from "./sample-report";
import { TrustStrip } from "./trust-strip";
import { TryIt } from "./try-it";

function listing(index: number, license: string | null = "mit") {
  return {
    id: `listing-${index}`,
    slug: `resource-${index}`,
    title: `Fixture resource ${index}`,
    description: "Original synthetic fixture.",
    url: "https://example.invalid/resource",
    type: "resource",
    difficulty: "medium",
    priceModel: index === 2 ? "paid" : "free",
    license,
    sourceRepo: "tech-interview-handbook",
    sourceCommit: "a".repeat(40),
    lastSynced: "2026-09-29T00:00:00.000Z",
    attribution: {
      party: `Publisher ${index % 2}`,
      sourceUrl: "https://example.invalid/source",
    },
  } as unknown as LandingDirectorySnapshot["items"][number];
}

function policy(
  name: string,
  status: LandingCompanyPolicy["status"],
): LandingCompanyPolicy {
  return {
    slug: name.toLowerCase(),
    name,
    status,
    verification: "verified",
    sourceUrl: "https://example.invalid/policy",
    sourceDate: "2026-09-01T00:00:00.000Z",
    lastChecked: "2026-09-29T00:00:00.000Z",
    stale: false,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("landing hero", () => {
  it.each(["en", "ar"] as const)(
    "leads with one claim, two actions and the trust line in %s",
    async (locale) => {
      render(
        await LandingHero({
          locale,
          signedIn: false,
          providers: ["github", "google"],
        }),
      );
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        "prepkit.landing.hero.headline",
      );
      expect(
        screen.getByRole("link", { name: /hero\.primary/ }),
      ).toHaveAttribute("href", `/${locale}/sign-in?create=1`);
      expect(
        screen.getByRole("link", { name: /hero\.secondary/ }),
      ).toHaveAttribute("href", "#pk-landing-try");
      const trust = screen.getByRole("list", {
        name: "prepkit.landing.hero.trustLabel",
      });
      expect(trust).toHaveTextContent(
        "GitHub / Google / prepkit.landing.hero.email",
      );
      expect(document.getElementById("pk-hero-cta")).not.toBeNull();
    },
  );

  it("gives a member signed-in actions and no sign-up reassurance (P1-3)", async () => {
    mocks.member = true;
    render(await LandingHero({ locale: "en", signedIn: true, providers: [] }));
    expect(
      screen.getByRole("link", { name: /hero\.primaryMember/ }),
    ).toHaveAttribute("href", "/en/member/interviews");
    expect(screen.queryByRole("link", { name: /hero\.primary$/ })).toBeNull();
    expect(
      screen.queryByRole("list", { name: "prepkit.landing.hero.trustLabel" }),
    ).toBeNull();
    expect(screen.queryByText("prepkit.landing.hero.free")).toBeNull();
    expect(screen.queryByText("prepkit.landing.hero.noCard")).toBeNull();
  });
});

describe("sample report", () => {
  it("is labeled a sample, links each evidence chip to its phrase and keeps not-assessed rows", async () => {
    const { container } = render(await SampleReport({ locale: "en" }));
    expect(screen.getByText("prepkit.landing.demo.label")).toBeVisible();
    expect(screen.getByText("prepkit.landing.demo.caption")).toBeVisible();
    for (const id of [1, 2]) {
      expect(container.querySelector(`mark#pk-ev-${id}`)).not.toBeNull();
      expect(container.querySelector(`a[href="#pk-ev-${id}"]`)).not.toBeNull();
    }
    expect(screen.getAllByText("prepkit.interview.notAssessed")).toHaveLength(
      2,
    );
  });

  it.each(["en", "ar"] as const)(
    "paints every row, score and bar in the server HTML with one score label (P2-11, P2-13) in %s",
    async (locale) => {
      const { container } = render(await SampleReport({ locale }));
      // P2-11: nothing waits on an animation to appear; only the evidence
      // marks carry a sequence delay.
      expect(container.querySelectorAll("[data-seq]")).toHaveLength(0);
      expect(container.querySelectorAll(".pk-count, .pk-bar")).toHaveLength(0);
      expect(
        Array.from(container.querySelectorAll<HTMLElement>("[style]")).filter(
          (node) => node.style.getPropertyValue("--pk-seq") !== "",
        ),
      ).toHaveLength(2);
      const rows = container.querySelectorAll("[data-report-row]");
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.textContent?.trim()).not.toBe("");
      }
      // P2-13: "Correctness" reads "3/4" once, as text and as its
      // accessible definition; no hidden duplicate or "/4" fragment.
      const term = screen.getByText("prepkit.interview.rubric.correctness");
      const definition = term.nextElementSibling as HTMLElement;
      const score = 'prepkit.landing.demo.score {"score":"3","max":"4"}';
      expect(definition.textContent).toBe(score);
      expect(screen.getAllByText(score)[0]).not.toHaveClass("sr-only");
      for (const hidden of container.querySelectorAll(".sr-only"))
        expect(hidden.textContent).not.toContain("demo.score");
      expect(container.textContent).not.toMatch(/\/\s*4\s*prepkit/);
    },
  );
});

describe("proof strip", () => {
  it("shows at most four non-zero live counts", async () => {
    const { container } = render(
      await TrustStrip({
        locale: "en",
        listings: 580,
        stats: {
          checkedPolicies: 11,
          practiceSessions: 4,
          questions: 103,
          sources: [],
        },
        repository: { url: "https://github.com/o/r", github: "o/r", stars: 7 },
      }),
    );
    const ids = [...container.querySelectorAll("[data-trust-item]")].map(
      (node) => node.getAttribute("data-trust-item"),
    );
    expect(ids).toEqual(["listings", "questions", "policies", "stars"]);
    expect(container).toHaveTextContent("580");
  });

  it("drops zero counts and disappears with nothing to show", async () => {
    const { container } = render(
      await TrustStrip({
        locale: "en",
        listings: 0,
        stats: {
          checkedPolicies: 0,
          practiceSessions: 2,
          questions: 0,
          sources: [],
        },
        repository: null,
      }),
    );
    expect(
      [...container.querySelectorAll("[data-trust-item]")].map((node) =>
        node.getAttribute("data-trust-item"),
      ),
    ).toEqual(["sessions"]);
    const empty = await TrustStrip({
      locale: "en",
      listings: 0,
      stats: null,
      repository: null,
    });
    expect(empty).toBeNull();
  });
});

describe("how it works", () => {
  it("renders three steps beside a finished, annotated sample sheet", async () => {
    const { container } = render(await HowItWorks({ locale: "en" }));
    expect(container.querySelectorAll("[data-how-step]")).toHaveLength(3);
    // Server markup is the finished sheet (no-JS, phones, reduced motion).
    expect(container.querySelector(".pk-how")).toHaveAttribute(
      "data-step",
      "3",
    );
    expect(container.querySelectorAll("mark.pk-ann")).toHaveLength(2);
    // P2-12: every step and sheet part is in the markup without hidden or
    // dimmed inline state; staging lives only in reduced-motion-gated CSS.
    for (const node of container.querySelectorAll<HTMLElement>(
      "[data-how-step], [data-from]",
    )) {
      expect(node).not.toHaveAttribute("hidden");
      expect(node.style.opacity).toBe("");
    }
    expect(
      screen.getByText("prepkit.landing.how.notes.correctness"),
    ).toBeVisible();
    expect(screen.getByText("prepkit.landing.demo.label")).toBeVisible();
  });
});

describe("try it", () => {
  it("offers one question per mode, the key notice and the practice-only rule", async () => {
    render(await TryIt({ locale: "en", signedIn: false }));
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.getAllByRole("tabpanel", { hidden: true })).toHaveLength(4);
    expect(
      screen.getByRole("link", { name: /practice\.key\.title/ }),
    ).toHaveAttribute("href", "/en/legal/byok");
    expect(
      screen.getByText("prepkit.landing.practice.integrity"),
    ).toBeVisible();
    fireEvent.click(screen.getAllByRole("tab")[2] as HTMLElement);
    expect(screen.getAllByRole("tab")[2]).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("names the action for what it does and hides visitor notes from members (P1-3)", async () => {
    const { unmount } = render(await TryIt({ locale: "en", signedIn: false }));
    expect(
      screen.getAllByRole("button", {
        name: "prepkit.landing.practice.try.submit",
        hidden: true,
      }),
    ).toHaveLength(4);
    expect(
      screen.getAllByText("prepkit.landing.practice.try.note").length,
    ).toBeGreaterThan(0);
    unmount();
    mocks.member = true;
    render(await TryIt({ locale: "en", signedIn: true }));
    expect(
      screen.getAllByRole("button", {
        name: "prepkit.landing.practice.try.submitMember",
        hidden: true,
      }),
    ).toHaveLength(4);
    expect(screen.queryByText("prepkit.landing.practice.try.note")).toBeNull();
  });

  it("offers a labeled sample report per mode beside the practice action", async () => {
    const { container } = render(
      await TryIt({ locale: "en", signedIn: false }),
    );
    const panels = screen.getAllByRole("tabpanel", { hidden: true });
    for (const [index, mode] of [
      "technical",
      "behavioral",
      "system_design",
      "genai",
    ].entries()) {
      const panel = panels[index] as HTMLElement;
      const toggle = within(panel).getByRole("button", {
        name: /prepkit\.landing\.sampleReport\.open/,
        hidden: true,
      });
      // "Sample" is visible before the report opens.
      expect(toggle).toHaveTextContent("prepkit.landing.demo.label");
      const report = panel.querySelector(`[data-sample-report="${mode}"]`);
      expect(report).not.toBeNull();
      expect(report).toHaveTextContent("prepkit.landing.demo.label");
      expect(report).toHaveTextContent(`samples.${mode}.question`);
      expect(report).toHaveTextContent(`samples.${mode}.answer`);
      expect(report).toHaveTextContent(`samples.${mode}.notes.communication`);
      expect(report).toHaveTextContent("prepkit.interview.notAssessed");
    }
    // Opening the sample neither stores a draft nor tracks a report view.
    const first = within(panels[0] as HTMLElement).getByRole("button", {
      name: /sampleReport\.open/,
    });
    expect(first).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(
      container.querySelector('[data-sample-report="technical"]'),
    ).toBeVisible();
    expect(window.localStorage.length).toBe(0);
  });
});

describe("feature bento", () => {
  const listings = [
    listing(1),
    listing(2, "cc-by-4.0"),
    listing(3),
    listing(4),
  ];

  it("shows three compact cards with source popovers and one visible attribution line", async () => {
    const { container } = render(
      await BentoSection({
        locale: "en",
        listings,
        total: 580,
        policies: [policy("Acme", "no"), policy("Globex", "yes")],
        repository: null,
      }),
    );
    expect(screen.getByRole("search")).toHaveAttribute("action", "/en/search");
    const popovers = container.querySelectorAll("[popover]");
    expect(popovers).toHaveLength(3);
    for (const node of popovers) {
      expect(
        container.querySelector(`[popovertarget="${node.id}"]`),
      ).not.toBeNull();
    }
    const line = container.querySelector("[data-attribution-line]");
    expect(line).toHaveTextContent("Publisher 1");
    expect(line).toHaveTextContent("Publisher 0");
    expect(within(line as HTMLElement).getByRole("link")).toHaveAttribute(
      "href",
      "/en/legal/attribution",
    );
    expect(
      screen.getByRole("link", { name: /directory\.all/ }),
    ).toHaveAttribute("href", "/en/search");
    // Only free listings get the Free chip.
    expect(screen.getAllByText("prepkit.ui.listing.price.free")).toHaveLength(
      2,
    );
  });

  it("hides an unknown difficulty badge on directory tiles (prompt 62 P1-23)", async () => {
    const unknown = {
      ...listing(1),
      difficulty: "unknown",
    } as LandingDirectorySnapshot["items"][number];
    render(
      await BentoSection({
        locale: "en",
        listings: [unknown, listing(3), listing(4)],
        total: 3,
        policies: [],
        repository: null,
      }),
    );
    expect(
      screen.queryByText("prepkit.registries.difficultyLevels.unknown"),
    ).toBeNull();
    expect(
      screen.getAllByText("prepkit.registries.difficultyLevels.medium"),
    ).toHaveLength(2);
  });

  it("renders when a newest listing is original and has no license", async () => {
    const { container } = render(
      await BentoSection({
        locale: "en",
        listings: [listing(1, null), listing(2, "cc-by-4.0"), listing(3)],
        total: 3,
        policies: [],
        repository: null,
      }),
    );
    expect(container.querySelector("[data-attribution-line]")).not.toBeNull();
  });

  it("checks a company, keeps the recruiter caveat and falls back to the source page", async () => {
    const { container } = render(
      await BentoSection({
        locale: "en",
        listings: [],
        total: 0,
        policies: [policy("Acme", "no"), policy("Globex", "yes")],
        repository: null,
      }),
    );
    expect(container.querySelector("[data-attribution-line]")).toBeNull();
    expect(screen.getByText("prepkit.companies.allowsAI.no")).toBeVisible();
    // P1-31: "Policy dated" and "Last checked" are separate, labelled and
    // formatted with Intl in the page locale.
    expect(container.querySelector("[data-policy-dates]")).toHaveTextContent(
      'prepkit.ui.aiPolicy.sourceDate {"date":"Sep 1, 2026"} · prepkit.ui.aiPolicy.lastChecked {"date":"Sep 29, 2026"}',
    );
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "glo" },
    });
    expect(screen.getByText("prepkit.companies.allowsAI.yes")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "zzz" },
    });
    expect(screen.getByText("prepkit.landing.bento.rules.none")).toBeVisible();
    expect(
      container.querySelector('[data-legal-placement="ai-policy"]'),
    ).toHaveTextContent("prepkit.companies.policy.confirmWithRecruiter");
    expect(
      screen.getByRole("link", { name: /bento\.openSource\.cta/ }),
    ).toHaveAttribute("href", "/en/legal/open-source");
  });

  it("links the repository with its stars and hides the checker without policies", async () => {
    render(
      await BentoSection({
        locale: "en",
        listings: [],
        total: 0,
        policies: [],
        repository: {
          url: "https://github.com/o/r",
          github: "o/r",
          stars: 12,
        },
      }),
    );
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.getByRole("link", { name: /openSource\.repoCta/ }),
    ).toHaveAttribute("href", "https://github.com/o/r");
    expect(screen.getByText("12")).toBeVisible();
  });
});

describe("founder, FAQ and closing band", () => {
  it("names the real builder with a photo and public profiles, never a placeholder", async () => {
    const { container } = render(await FounderSection({ locale: "en" }));
    expect(screen.getByText("Selmi Abderrahim")).toBeVisible();
    expect(screen.getByText("prepkit.landing.founder.role")).toBeVisible();
    expect(screen.getByText("prepkit.landing.founder.story")).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "prepkit.landing.founder.title" }),
    ).toBeInTheDocument();
    // The question-mark avatar and catalog placeholders are gone.
    expect(screen.queryByText("?")).toBeNull();
    expect(container.textContent).not.toMatch(/TODO\s*[:：]/);
    expect(screen.queryByText("prepkit.landing.founder.name")).toBeNull();
    const photo = container.querySelector("img");
    expect(decodeURIComponent(photo?.getAttribute("src") ?? "")).toContain(
      "/images/founder/selmi-abderrahim",
    );
    for (const [name, href] of [
      [/GitHub/, "https://github.com/SelmiAbderrahim"],
      [/^X\b/, "https://x.com/rahim_selmi"],
    ] as const) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveAttribute("target", "_blank");
    }
    expect(
      screen.getByRole("link", { name: /legal\.pages\.about\.title/ }),
    ).toHaveAttribute("href", "/en/legal/about");
  });

  it("shows the top five questions closed and links the full list", async () => {
    const faqs = await landingTopFaqs("en");
    expect(faqs.map((faq) => faq.id)).toEqual([...LANDING_TOP_FAQ_IDS]);
    expect((await landingFaqs("en")).length).toBeGreaterThan(faqs.length);
    const { container } = render(await FaqSection({ locale: "en", faqs }));
    const details = container.querySelectorAll("details");
    expect(details).toHaveLength(faqs.length);
    for (const item of details) expect(item).not.toHaveAttribute("open");
    expect(screen.getByRole("link", { name: /faq\.all/ })).toHaveAttribute(
      "href",
      "/en/faq",
    );
  });

  it("ends with one action", async () => {
    render(await FinalCta({ locale: "en", signedIn: false }));
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("sends a member back to practice from the closing band (P1-3)", async () => {
    mocks.member = true;
    render(await FinalCta({ locale: "en", signedIn: true }));
    expect(
      screen.getByRole("link", { name: /hero\.primaryMember/ }),
    ).toHaveAttribute("href", "/en/member/interviews");
  });

  it("renders a page intro with an optional lede", () => {
    const { rerender } = render(<PageIntro title="About" lede="Short." />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "About",
    );
    expect(screen.getByText("Short.")).toBeVisible();
    rerender(<PageIntro title="FAQ" />);
    expect(screen.queryByText("Short.")).toBeNull();
  });
});
