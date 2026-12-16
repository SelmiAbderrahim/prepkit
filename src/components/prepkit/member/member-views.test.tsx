import { render, screen, within } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  saved: vi.fn(),
  progress: vi.fn(),
  profile: vi.fn(),
  savedTabs: vi.fn(),
  companyPages: vi.fn(async () => new Set(["acme"]) as ReadonlySet<string>),
  roadmapPages: vi.fn(
    async () =>
      new Map([["backend-core", "/roadmaps/backend-engineer"]]) as ReadonlyMap<
        string,
        string
      > | null,
  ),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async ({ namespace }: { namespace: string }) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) =>
        `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
      // Rich messages render their key; tag callbacks are not invoked.
      { rich: (key: string) => `${namespace}.${key}` },
    ),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({
    account: {
      overview: mocks.overview,
      saved: mocks.saved,
      progress: mocks.progress,
      profile: mocks.profile,
    },
  }),
}));
vi.mock("./company-links", () => ({
  companyPageSlugs: mocks.companyPages,
  roadmapPagePaths: mocks.roadmapPages,
}));
vi.mock("./list-actions", () => ({
  DeleteSessionButton: (props: {
    sessionId: string;
    describedBy: string;
    labels: Record<string, string>;
  }) => (
    <button
      type="button"
      data-testid="delete-session"
      data-session={props.sessionId}
      aria-describedby={props.describedBy}
    >
      {Object.values(props.labels).join("|")}
    </button>
  ),
  RemoveSavedButton: (props: {
    targetType: string;
    targetId: string;
    describedBy: string;
    labels: Record<string, string>;
  }) => (
    <button
      type="button"
      data-testid="remove-saved"
      data-target={`${props.targetType}:${props.targetId}`}
      aria-describedby={props.describedBy}
    >
      {Object.values(props.labels).join("|")}
    </button>
  ),
}));
// The client tabs leaf (hooks) is covered in saved-tabs.test.tsx; here it
// renders what the server sends first: the tabs and the requested panel.
vi.mock("./saved-tabs", () => ({
  SavedTabs: (props: {
    label: string;
    initial: string;
    tabs: { id: string; href: string; label: string; count: number }[];
    panels: Record<string, React.ReactNode>;
  }) => {
    mocks.savedTabs(props);
    return (
      <>
        <nav aria-label={props.label}>
          {props.tabs.map((tab) => (
            <a
              key={tab.id}
              href={tab.href}
              aria-current={tab.id === props.initial ? "page" : undefined}
            >
              {tab.label} <span>{tab.count}</span>
            </a>
          ))}
        </nav>
        <div data-saved-panel={props.initial}>
          {props.panels[props.initial]}
        </div>
      </>
    );
  },
}));
vi.mock("./privacy-actions", () => ({
  ExportDataButton: ({ fileName }: { fileName: string }) => (
    <button type="button">{fileName}</button>
  ),
  DeleteAccountDialog: ({ email }: { email: string }) => (
    <button type="button">{email}</button>
  ),
}));
vi.mock("./settings-forms", () => ({
  SettingsForm: ({
    initialName,
    initial,
    accountDetails,
    labels,
  }: {
    initialName: string;
    initial: { newsletterOptIn: boolean };
    accountDetails: React.ReactNode;
    labels: Record<string, string>;
  }) => (
    <form data-settings-form>
      {accountDetails}
      <div>profile:{initialName}</div>
      <div>newsletter:{String(initial.newsletterOptIn)}</div>
      <div data-testid="settings-labels">{Object.keys(labels).join(",")}</div>
    </form>
  ),
}));
vi.mock("../growth/growth-boundary", () => ({
  GrowthBoundary: ({
    ui,
    children,
  }: {
    ui?: string[];
    children: React.ReactNode;
  }) => <div data-boundary-ui={(ui ?? []).join(",")}>{children}</div>,
}));
vi.mock("@/components/prepkit/shell/theme-toggle", () => ({
  PkThemeToggle: () => <button type="button">theme</button>,
  PublicThemeToggle: () => <button type="button">theme</button>,
  PkThemeRadios: ({ legend }: { legend: string }) => (
    <fieldset>
      <legend>{legend}</legend>
    </fieldset>
  ),
}));

import { DashboardSections, ProgressBar } from "./dashboard-view";
import { PrivacyView } from "./privacy-view";
import { ProgressView } from "./progress-view";
import { SavedView } from "./saved-view";
import { SettingsView } from "./settings-view";
import {
  SectionError,
  attempt,
  formatMemberDate,
  savedItemHref,
} from "./shared";

let resolvedNodeKey = 0;

async function resolve(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) {
    const children = await Promise.all(node.map(resolve));
    return children.map((child) => {
      if (!React.isValidElement(child) || child.key !== null) return child;
      resolvedNodeKey += 1;
      return React.cloneElement(child, { key: `resolved-${resolvedNodeKey}` });
    });
  }
  if (!React.isValidElement(node)) return node;
  if (typeof node.type === "function") {
    const component = node.type as (
      props: unknown,
    ) => React.ReactNode | Promise<React.ReactNode>;
    return resolve(await component(node.props));
  }
  const props = node.props as { children?: React.ReactNode };
  return React.cloneElement(node, {}, await resolve(props.children));
}

const totals = { listing: 0, company: 0, question: 0, roadmap: 0 };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.overview.mockResolvedValue({
    saved: [],
    totals,
    progress: [],
    interviews: [],
  });
  mocks.saved.mockResolvedValue({ items: [], totals, hasMore: false, page: 1 });
  mocks.progress.mockResolvedValue([]);
  mocks.profile.mockResolvedValue({
    name: "Member",
    email: "member@example.test",
    preferences: {
      locale: null,
      newsletterOptIn: false,
      newsletterConsentAt: null,
      submissionEmails: true,
    },
  });
});

describe("member dashboard and list views", () => {
  it("renders first-use, read error, and a populated dashboard", async () => {
    const first = render(await resolve(<DashboardSections locale="en" />));
    expect(screen.getByText(/firstUseTitle/)).toBeVisible();
    first.unmount();
    mocks.overview.mockRejectedValueOnce(new Error("offline"));
    const failed = render(await resolve(<DashboardSections locale="ar" />));
    expect(screen.getByText(/loadErrorTitle/)).toBeVisible();
    failed.unmount();
    mocks.overview.mockResolvedValue({
      saved: [
        {
          targetType: "listing",
          targetId: "1",
          title: "Fixture",
          slug: "fixture",
          available: true,
          savedAt: "2026-01-01T00:00:00.000Z",
        },
        {
          targetType: "company",
          targetId: "2",
          title: null,
          slug: null,
          available: false,
          savedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      totals: { ...totals, listing: 1, company: 1 },
      progress: [
        {
          roadmapId: "r",
          title: "Roadmap",
          slug: "roadmap",
          available: true,
          completed: 1,
          total: 2,
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      interviews: [
        {
          id: "i",
          mode: "technical",
          status: "completed",
          startedAt: "2026-01-01T00:00:00.000Z",
          endedAt: "2026-01-01T01:00:00.000Z",
          report: {
            criteria: [
              { key: "correctness", assessed: true, score: 3 },
              { key: "communication", assessed: false, score: null },
            ],
          },
        },
      ],
    });
    render(await resolve(<DashboardSections locale="en" />));
    expect(screen.getByText("Fixture")).toBeVisible();
    expect(screen.getByText(/savedUnavailable/)).toBeVisible();
    expect(screen.getByText(/notAssessed/)).toBeVisible();
    // Prompt 58 (D39): each recent session carries its own delete control,
    // described by that session's status line.
    const remove = screen.getByTestId("delete-session");
    expect(remove).toHaveAttribute("data-session", "i");
    expect(remove).toHaveAccessibleDescription(/interviewStatus\.completed/);
    expect(remove).toHaveTextContent(
      [
        "prepkit.member.dashboard.interviewDelete",
        "prepkit.member.dashboard.interviewDeleteConfirm",
        "prepkit.member.privacy.deleteConfirm",
        "prepkit.member.privacy.deletePending",
        "prepkit.member.privacy.cancel",
        "prepkit.member.privacy.offline",
        "prepkit.member.privacy.failed",
      ].join("|"),
    );
    // Prompt 61 P2.11: each row opens its owned session (feedback here),
    // and the section links to the full history.
    expect(
      screen.getByRole("link", {
        name: "prepkit.member.history.actions.report",
      }),
    ).toHaveAttribute("href", "/en/member/interviews?session=i");
    expect(
      screen.getByRole("link", {
        name: "prepkit.member.dashboard.interviewsViewAll",
      }),
    ).toHaveAttribute("href", "/en/member/interviews/history");
  });

  it("offers one precise Continue link, newest first, with an empty state (prompt 61 P4.6)", async () => {
    const session = (status: string, at: string) => ({
      id: `s-${status}`,
      mode: "technical",
      status,
      startedAt: at,
      endedAt: status === "active" ? null : at,
      question: null,
      report: null,
    });
    const roadmap = (completed: number, at: string, available = true) => ({
      roadmapId: "r",
      title: available ? "Backend roadmap" : null,
      slug: available ? "backend" : null,
      available,
      completed,
      total: 4,
      updatedAt: at,
    });
    const base = { saved: [], totals };
    const continueLink = () =>
      screen
        .getByRole("region", {
          name: "prepkit.member.dashboard.continueHeading",
        })
        .querySelector("a");
    // A roadmap step newer than the last session wins.
    mocks.overview.mockResolvedValueOnce({
      ...base,
      progress: [roadmap(1, "2026-10-05T10:00:00.000Z")],
      interviews: [session("active", "2026-10-04T10:00:00.000Z")],
    });
    let view = render(await resolve(<DashboardSections locale="ar" />));
    expect(continueLink()).toHaveAttribute(
      "href",
      "/ar/roadmaps/backend#roadmap-progress",
    );
    expect(continueLink()).toHaveTextContent("continueRoadmapAction");
    view.unmount();
    // A roadmap embedded by a role page links to that page directly: the
    // roadmap-slug URL redirects, and a client redirect drops the fragment.
    mocks.overview.mockResolvedValueOnce({
      ...base,
      progress: [
        { ...roadmap(1, "2026-10-05T10:00:00.000Z"), slug: "backend-core" },
      ],
      interviews: [],
    });
    view = render(await resolve(<DashboardSections locale="en" />));
    expect(continueLink()).toHaveAttribute(
      "href",
      "/en/roadmaps/backend-engineer#roadmap-progress",
    );
    view.unmount();
    // A newer active session resumes; a retired roadmap is never offered.
    mocks.overview.mockResolvedValueOnce({
      ...base,
      progress: [roadmap(1, "2026-10-06T10:00:00.000Z", false)],
      interviews: [session("active", "2026-10-04T10:00:00.000Z")],
    });
    view = render(await resolve(<DashboardSections locale="en" />));
    expect(continueLink()).toHaveAttribute(
      "href",
      "/en/member/interviews?session=s-active",
    );
    expect(continueLink()).toHaveTextContent("continueResume");
    view.unmount();
    // Abandoned sessions and finished roadmaps leave the useful empty state.
    mocks.overview.mockResolvedValueOnce({
      ...base,
      progress: [roadmap(4, "2026-10-06T10:00:00.000Z")],
      interviews: [session("abandoned", "2026-10-04T10:00:00.000Z")],
    });
    render(await resolve(<DashboardSections locale="en" />));
    expect(screen.getByText(/\.continueEmpty$/)).toBeVisible();
    expect(continueLink()).toHaveAttribute("href", "/en/member/interviews");
  });

  it("renders every dashboard empty and unavailable subsection branch", async () => {
    mocks.overview.mockResolvedValue({
      saved: [],
      totals: { ...totals, listing: 1 },
      progress: [
        {
          roadmapId: "hidden",
          title: null,
          slug: null,
          available: false,
          completed: 1,
          total: 2,
          updatedAt: "bad",
        },
      ],
      interviews: [
        {
          id: "active",
          mode: "behavioral",
          status: "active",
          startedAt: "bad",
          endedAt: null,
          report: null,
        },
      ],
    });
    const unavailable = render(
      await resolve(<DashboardSections locale="ar" />),
    );
    expect(screen.getAllByText(/savedUnavailable/)).toHaveLength(1);
    expect(screen.getByText(/interviewNoReport/)).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "prepkit.member.history.actions.resume",
      }),
    ).toHaveAttribute("href", "/ar/member/interviews?session=active");
    unavailable.unmount();

    mocks.overview.mockResolvedValue({
      saved: [],
      totals: { ...totals, company: 1 },
      progress: [],
      interviews: [],
    });
    render(await resolve(<DashboardSections locale="en" />));
    expect(screen.getByText(/\.savedEmpty$/)).toBeVisible();
    expect(screen.getByText(/\.progressEmpty$/)).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "prepkit.member.dashboard.browseRoadmaps",
      }),
    ).toHaveAttribute("href", "/en/roadmaps");
    expect(screen.getByText(/\.interviewsEmpty$/)).toBeVisible();
  });

  it("renders saved filtering, paging, unavailable and error/empty states", async () => {
    render(
      await resolve(
        <SavedView locale="en" searchParams={{ type: "bad", page: "bad" }} />,
      ),
    );
    expect(screen.getByText(/emptyTitle/)).toBeVisible();
    screen
      .getByText(/emptyTitle/)
      .closest("section")
      ?.remove();
    mocks.saved.mockResolvedValueOnce({
      items: [
        {
          targetType: "roadmap",
          targetId: "r",
          title: null,
          slug: null,
          available: false,
          savedAt: "bad",
        },
      ],
      totals: { ...totals, roadmap: 1 },
      hasMore: true,
      page: 1,
    });
    const populated = render(
      await resolve(
        <SavedView
          locale="ar"
          searchParams={{ type: "roadmap", page: "1001" }}
        />,
      ),
    );
    expect(screen.getByText(/unavailableItem/)).toBeVisible();
    expect(screen.getByText(/next/)).toBeVisible();
    // Prompt 58 (D40): an item that is no longer listed can still be removed.
    const removeUnavailable = screen.getByTestId("remove-saved");
    expect(removeUnavailable).toHaveAttribute("data-target", "roadmap:r");
    expect(removeUnavailable).toHaveAccessibleDescription(/unavailableItem/);
    expect(removeUnavailable).toHaveTextContent(
      [
        "prepkit.member.saved.remove",
        "prepkit.member.saved.removing",
        "prepkit.member.privacy.offline",
        "prepkit.member.privacy.failed",
      ].join("|"),
    );
    populated.unmount();
    mocks.saved.mockRejectedValueOnce(new Error("offline"));
    render(
      await resolve(<SavedView locale="en" searchParams={{ page: ["2"] }} />),
    );
    expect(screen.getByText(/errorTitle/)).toBeVisible();
  });

  it("renders filtered-empty reset, available saved items, and previous-only paging", async () => {
    const filtered = render(
      await resolve(
        <SavedView locale="en" searchParams={{ type: "listing" }} />,
      ),
    );
    // P2-3: a kind with nothing saved says which kind.
    expect(screen.getByText(/emptyKind\.listing\.title/)).toBeVisible();
    expect(screen.getByText(/emptyKind\.listing\.body/)).toBeVisible();
    expect(screen.getByText(/showAll/)).toBeVisible();
    filtered.unmount();

    mocks.saved.mockResolvedValueOnce({
      items: [
        {
          targetType: "listing",
          targetId: "available",
          title: "Available fixture",
          slug: "available-fixture",
          available: true,
          savedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      totals: { ...totals, listing: 1 },
      hasMore: false,
      page: 2,
    });
    render(
      await resolve(<SavedView locale="ar" searchParams={{ page: "2" }} />),
    );
    expect(
      screen.getByRole("link", { name: "Available fixture" }),
    ).toHaveAttribute("href", "/ar/listings/available-fixture");
    expect(screen.getByText(/previous/)).toBeVisible();
    expect(screen.queryByText(/next/)).not.toBeInTheDocument();
    // Prompt 62 P1-24: a row names its single kind, a filter the group, both
    // from the shared taxonomy map (never the listing-type label).
    expect(
      screen.getByText(/prepkit\.taxonomy\.itemKinds\.listing\.one$/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: /prepkit\.taxonomy\.itemKinds\.listing\.other/,
      }),
    ).toBeVisible();
  });

  it.each(["listing", "company", "question", "roadmap"] as const)(
    "names the empty %s tab specifically (P2-3)",
    async (kind) => {
      render(
        await resolve(<SavedView locale="en" searchParams={{ type: kind }} />),
      );
      expect(
        screen.getByRole("heading", {
          name: `prepkit.member.saved.emptyKind.${kind}.title`,
        }),
      ).toBeVisible();
      expect(screen.queryByText(/emptyFilteredTitle/)).toBeNull();
    },
  );

  it("renders every tab's view on the server from one read when it holds them all (P2-3)", async () => {
    const item = (targetType: string, targetId: string) => ({
      targetType,
      targetId,
      title: `${targetType} ${targetId}`,
      slug: targetId,
      available: true,
      savedAt: "2026-10-01T00:00:00.000Z",
    });
    mocks.saved.mockResolvedValue({
      items: [item("listing", "l1"), item("roadmap", "r1")],
      totals: { ...totals, listing: 1, roadmap: 1 },
      hasMore: false,
      page: 1,
    });
    const page = render(
      await resolve(<SavedView locale="ar" searchParams={{}} />),
    );
    expect(mocks.saved).toHaveBeenCalledTimes(1);
    const props = mocks.savedTabs.mock.calls[0]?.[0] as {
      initial: string;
      tabs: { id: string; href: string; count: number }[];
      panels: Record<string, React.ReactNode>;
    };
    expect(props.initial).toBe("all");
    expect(Object.keys(props.panels)).toEqual([
      "all",
      "listing",
      "company",
      "question",
      "roadmap",
    ]);
    expect(props.tabs.map((tab) => [tab.id, tab.href, tab.count])).toEqual([
      ["all", "/ar/member/saved", 2],
      ["listing", "/ar/member/saved?type=listing", 1],
      ["company", "/ar/member/saved?type=company", 0],
      ["question", "/ar/member/saved?type=question", 0],
      ["roadmap", "/ar/member/saved?type=roadmap", 1],
    ]);
    page.unmount();
    // Each kind's panel is built from the same read, with only that kind.
    const roadmap = render(<div>{await resolve(props.panels.roadmap)}</div>);
    expect(
      within(roadmap.container).getByRole("link", { name: "roadmap r1" }),
    ).toBeVisible();
    expect(
      within(roadmap.container).queryByRole("link", { name: "listing l1" }),
    ).toBeNull();
    // Row ids are scoped per panel, so describedby never collides.
    expect(
      roadmap.container.querySelector("#pk-saved-roadmap-roadmap-r1"),
    ).toBeTruthy();
    roadmap.unmount();
    const company = render(<div>{await resolve(props.panels.company)}</div>);
    expect(company.getByText(/emptyKind\.company\.title/)).toBeInTheDocument();
  });

  it("reads a kind on its own when the first page does not hold all of it (P2-3)", async () => {
    mocks.saved.mockImplementation(
      async ({ targetType }: { targetType?: string }) => ({
        items:
          targetType === "question"
            ? [
                {
                  targetType: "question",
                  targetId: "q1",
                  title: "Question one",
                  slug: "q1",
                  available: true,
                  savedAt: "2026-10-01T00:00:00.000Z",
                },
              ]
            : [],
        totals: { ...totals, question: 30 },
        hasMore: targetType === "question",
        page: 1,
      }),
    );
    render(
      await resolve(
        <SavedView locale="en" searchParams={{ type: "roadmap" }} />,
      ),
    );
    const kinds = mocks.saved.mock.calls.map(
      (call) => (call[0] as { targetType?: string }).targetType ?? "all",
    );
    expect(kinds.sort()).toEqual(["all", "question", "roadmap"]);
    mocks.saved.mockReset();
  });

  it("renders progress empty, error, listed and retired roadmaps", async () => {
    const empty = render(await resolve(<ProgressView locale="en" />));
    expect(screen.getByText(/emptyTitle/)).toBeVisible();
    empty.unmount();
    mocks.progress.mockRejectedValueOnce(new Error("offline"));
    const failed = render(await resolve(<ProgressView locale="ar" />));
    expect(screen.getByText(/errorTitle/)).toBeVisible();
    failed.unmount();
    mocks.progress.mockResolvedValue([
      {
        roadmapId: "r",
        title: "Roadmap",
        slug: "roadmap",
        available: true,
        completed: 20,
        total: 30,
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        roadmapId: "retired",
        title: null,
        slug: null,
        available: false,
        completed: 5,
        total: 20,
        updatedAt: "bad",
      },
    ]);
    render(await resolve(<ProgressView locale="en" />));
    expect(screen.getByText(/progress\.usage/)).toHaveTextContent('"count":25');
    expect(screen.getByRole("link", { name: "Roadmap" })).toHaveAttribute(
      "href",
      "/en/roadmaps/roadmap",
    );
    expect(screen.getByText(/unavailableItem/)).toBeVisible();
  });

  it("gives standalone member links their touch target from block padding (P2-2)", async () => {
    mocks.overview.mockResolvedValue({
      saved: [
        {
          targetType: "listing",
          targetId: "l1",
          slug: "one",
          title: "One",
          available: true,
          savedAt: "2026-09-01T00:00:00.000Z",
        },
      ],
      totals: { ...totals, listing: 1 },
      progress: [],
      interviews: [],
    });
    render(await resolve(<DashboardSections locale="en" />));
    const browse = screen.getByRole("link", {
      name: /dashboard\.browseRoadmaps/,
    });
    expect(browse).toHaveClass("block", "w-fit", "py-3", "leading-5");
    expect(browse).not.toHaveClass("min-h-11");
    expect(browse).not.toHaveClass("inline-flex");
  });

  it("sends roadmap discovery actions to the roadmap index, not search", async () => {
    // Prompt 61 P1.1 (audit A2): both used to link to /search.
    const progress = render(await resolve(<ProgressView locale="ar" />));
    expect(
      screen.getByRole("link", { name: "prepkit.member.progress.search" }),
    ).toHaveAttribute("href", "/ar/roadmaps");
    progress.unmount();
    const saved = render(
      await resolve(<SavedView locale="en" searchParams={{}} />),
    );
    expect(
      screen.getByRole("link", { name: "prepkit.member.saved.browseRoadmaps" }),
    ).toHaveAttribute("href", "/en/roadmaps");
    expect(
      screen.getByRole("link", { name: "prepkit.member.saved.search" }),
    ).toHaveAttribute("href", "/en/search");
    saved.unmount();
    render(
      await resolve(
        <SavedView locale="en" searchParams={{ type: "roadmap" }} />,
      ),
    );
    expect(
      screen.getByRole("link", { name: "prepkit.member.saved.browseRoadmaps" }),
    ).toHaveAttribute("href", "/en/roadmaps");
    // A saved roadmap keeps its stable slug URL; the detail route resolves it.
    expect(savedItemHref("en", "roadmap", "grind-75")).toBe(
      "/en/roadmaps/grind-75",
    );
  });

  it("links saved companies to their page or policy entry and offers per-type discovery (prompt 61 P4.3)", async () => {
    const company = (slug: string) => ({
      targetType: "company",
      targetId: slug,
      title: `Company ${slug}`,
      slug,
      available: true,
      savedAt: "2026-10-01T00:00:00.000Z",
    });
    mocks.saved.mockResolvedValueOnce({
      items: [company("acme"), company("bolt")],
      totals: { ...totals, company: 2 },
      hasMore: false,
      page: 1,
    });
    const saved = render(
      await resolve(
        <SavedView locale="en" searchParams={{ type: "company" }} />,
      ),
    );
    expect(screen.getByRole("link", { name: "Company acme" })).toHaveAttribute(
      "href",
      "/en/companies/acme",
    );
    expect(screen.getByRole("link", { name: "Company bolt" })).toHaveAttribute(
      "href",
      "/en/companies/ai-policies#company-bolt",
    );
    // P2-3: inside the Companies tab a row does not repeat "Company".
    expect(
      screen.queryByText(/prepkit\.taxonomy\.itemKinds\.company\.one$/),
    ).toBeNull();
    saved.unmount();
    // Without a company in the result, the directory is never read.
    mocks.companyPages.mockClear();
    for (const [type, name, href] of [
      ["company", "browseCompanies", "/en/companies/ai-policies"],
      ["question", "browseQuestions", "/en/questions"],
    ] as const) {
      const view = render(
        await resolve(<SavedView locale="en" searchParams={{ type }} />),
      );
      expect(
        screen.getByRole("link", { name: `prepkit.member.saved.${name}` }),
      ).toHaveAttribute("href", href);
      view.unmount();
    }
    expect(mocks.companyPages).not.toHaveBeenCalled();
    // An unreadable directory keeps the default company link.
    expect(savedItemHref("en", "company", "bolt", null)).toBe(
      "/en/companies/bolt",
    );
  });

  it("covers progress math and shared helpers deterministically", async () => {
    const { rerender } = render(<ProgressBar value={8} max={10} />);
    expect(document.querySelector('[style="width: 80%;"]')).toBeTruthy();
    rerender(<ProgressBar value={1} max={0} />);
    expect(document.querySelector('[style="width: 0%;"]')).toBeTruthy();
    expect(savedItemHref("ar", "question", "a/b")).toBe("/ar/questions/a%2Fb");
    expect(formatMemberDate("en", "bad")).toBeNull();
    await expect(attempt(async () => 3)).resolves.toBe(3);
    await expect(
      attempt(async () => {
        throw new Error("x");
      }),
    ).resolves.toBeNull();
    render(<SectionError title="No" retryLabel="Retry" retryHref="/retry" />);
    expect(screen.getByRole("link", { name: "Retry" })).toHaveAttribute(
      "href",
      "/retry",
    );
  });
});

describe("settings and privacy rendering", () => {
  it("renders settings data, saved notice, errors, and privacy actions", async () => {
    const settings = render(
      await resolve(
        <SettingsView locale="en" email="member@example.test" savedNotice />,
      ),
    );
    expect(screen.getByText("profile:Member")).toBeVisible();
    expect(screen.getByText("newsletter:false")).toBeVisible();
    expect(screen.getByRole("status")).toBeVisible();
    // P2-6: one settings form (one Save), with the status slot's copy.
    expect(document.querySelectorAll("form[data-settings-form]")).toHaveLength(
      1,
    );
    expect(document.querySelector("[data-boundary-ui]")).toHaveAttribute(
      "data-boundary-ui",
      "status",
    );
    expect(screen.getByTestId("settings-labels").textContent).toContain(
      "emailsHint",
    );
    settings.unmount();
    mocks.profile.mockRejectedValueOnce(new Error("offline"));
    const failed = render(
      await resolve(
        <SettingsView
          locale="ar"
          email="member@example.test"
          savedNotice={false}
        />,
      ),
    );
    expect(screen.getByText(/errorTitle/)).toBeVisible();
    // P2-9: the sign-in email is an LTR-isolated run in a start-aligned row,
    // shown even when the profile read fails.
    const shownEmail = document.querySelector("[data-account-email]");
    expect(shownEmail?.tagName).toBe("BDI");
    expect(shownEmail).toHaveAttribute("dir", "ltr");
    expect(shownEmail).toHaveTextContent("member@example.test");
    expect(shownEmail?.parentElement).toHaveClass("text-start");
    expect(shownEmail?.parentElement).not.toHaveAttribute("dir");
    failed.unmount();
    render(
      await resolve(<PrivacyView locale="en" email="member@example.test" />),
    );
    expect(
      screen.getByRole("button", { name: /prepkit-account-/ }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "member@example.test" }),
    ).toBeVisible();
  });
});
