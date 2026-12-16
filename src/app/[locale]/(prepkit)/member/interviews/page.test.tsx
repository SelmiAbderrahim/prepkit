import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  viewer: vi.fn(),
  companies: vi.fn(),
  practiceQuestion: vi.fn(),
  loader: vi.fn((props: Record<string, unknown>) => (
    <pre data-testid="loader">{JSON.stringify(props)}</pre>
  )),
  metadata: vi.fn((value: unknown) => value),
  messages: vi.fn(),
  setLocale: vi.fn(),
}));

vi.mock("@/components/locale-messages", () => ({
  LocaleMessages: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/prepkit/interview/loader", () => ({
  PracticeLoader: mocks.loader,
}));
vi.mock("@/components/prepkit/shell/page-header", () => ({
  pkTextLinkClass: "",
  ShellPageHeader: ({
    title,
    description,
    link,
  }: {
    title: string;
    description: string;
    link?: React.ReactNode;
  }) => (
    <>
      <header>{`${title}:${description}`}</header>
      {link}
    </>
  ),
}));
vi.mock("@/components/query-providers", () => ({
  QueryProviders: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/i18n/client-messages", () => ({
  prepkitClientMessages: () => ({ prepkit: { base: "base" } }),
}));
vi.mock("@/lib/i18n/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/i18n/config")>()),
  parseLocale: (value: string) => value,
}));
vi.mock("@/lib/prepkit/metadata", () => ({ prepkitMetadata: mocks.metadata }));
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({
    companyQuestions: {
      companies: mocks.companies,
      practiceQuestion: mocks.practiceQuestion,
    },
  }),
}));
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: mocks.viewer,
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
vi.mock("next-intl/server", () => ({
  getMessages: mocks.messages,
  getTranslations: async () => (key: string) => `practice.${key}`,
  setRequestLocale: mocks.setLocale,
}));

import PracticePage, { generateMetadata } from "./page";

const props = (
  searchParams: Record<string, string | string[] | undefined> = {},
) => ({
  params: Promise.resolve({ locale: "ar" }),
  searchParams: Promise.resolve(searchParams),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer.mockResolvedValue({ status: "member", userId: "member-35" });
  mocks.messages.mockResolvedValue({
    prepkit: {
      practice: { setup: "setup" },
      interview: { modes: "modes" },
      companies: { policy: "policy" },
    },
  });
  mocks.companies.mockResolvedValue([
    {
      id: "company-id",
      slug: "synthetic-company",
      name: "Synthetic Company",
      allowsAI: "unknown",
      policyStale: true,
      verificationStatus: "verified",
      policySourceUrl: "https://example.invalid/policy",
      sourcePublishedAt: new Date("2026-01-02T00:00:00.000Z"),
    },
  ]);
});

describe("practice route", () => {
  it("builds private localized metadata", async () => {
    await expect(generateMetadata(props())).resolves.toMatchObject({
      locale: "ar",
      path: "/member/interviews",
      title: "practice.title",
      description: "practice.positioning",
      visibility: "private",
    });
    expect(mocks.setLocale).toHaveBeenCalledWith("ar");
  });

  it("renders member setup with bounded directory prefill and policy evidence", async () => {
    render(
      await PracticePage(
        props({
          company: "synthetic-company",
          track: "system-design",
          role: "backend-engineer",
        }),
      ),
    );
    expect(
      screen.getByText("practice.title:practice.wizard.subtitle"),
    ).toBeVisible();
    const shell = screen
      .getByTestId("loader")
      .closest("[data-practice-route-shell]");
    expect(shell).toHaveClass("min-w-0");
    // Prompt 61 P2.10: the skeleton fallback reserves the layout instead of
    // a fixed 90rem block that left a mobile gap.
    expect(shell?.className).not.toMatch(/min-h-\[/);
    const passed = JSON.parse(screen.getByTestId("loader").textContent ?? "{}");
    expect(passed).toMatchObject({
      locale: "ar",
      owner: "member-35",
      company: "synthetic-company",
      // Prompt 64 P0-5: a registry role id becomes its localized label.
      role: "practice.backend-engineer",
      initialMode: "system_design",
      companies: [
        {
          id: "company-id",
          sourcePublishedAt: "2026-01-02T00:00:00.000Z",
        },
      ],
    });
  });

  it("ignores unknown tracks and older roadmap-title roles (prompt 64 P0-5)", async () => {
    render(
      await PracticePage(
        props({ track: "chess", role: "Behavioral interviews with STAR" }),
      ),
    );
    const passed = JSON.parse(screen.getByTestId("loader").textContent ?? "{}");
    expect(passed.role).toBe("");
    expect(passed.initialMode).toBeUndefined();
  });

  it("ignores array query values and recovers from catalog failure", async () => {
    mocks.companies.mockRejectedValue(new Error("synthetic catalog failure"));
    render(await PracticePage(props({ company: ["bad"], role: ["bad"] })));
    const passed = JSON.parse(screen.getByTestId("loader").textContent ?? "{}");
    expect(passed).toMatchObject({ companies: [], company: "", role: "" });
  });

  it("supplies empty client namespaces when optional catalogs are absent", async () => {
    mocks.messages.mockResolvedValue({ prepkit: {} });
    render(await PracticePage(props()));
    expect(
      JSON.parse(screen.getByTestId("loader").textContent ?? "{}"),
    ).toMatchObject({
      locale: "ar",
      owner: "member-35",
    });
  });

  it("fails closed for a non-member viewer", async () => {
    mocks.viewer.mockResolvedValue({ status: "guest" });
    expect(await PracticePage(props())).toBeNull();
    expect(mocks.companies).not.toHaveBeenCalled();
  });

  it("streams a layout-matched practice skeleton while the client leaf loads", async () => {
    const original = mocks.loader.getMockImplementation();
    // React retries a suspended render once, so suspend on every call here.
    mocks.loader.mockImplementation(() => {
      throw new Promise(() => {});
    });
    try {
      const { container } = render(await PracticePage(props()));
      const skeleton = container.querySelector("[data-practice-skeleton]");
      expect(skeleton).not.toBeNull();
      expect(
        within(skeleton as HTMLElement).getByRole("status"),
      ).toHaveTextContent("practice.loading");
      expect(
        skeleton?.querySelectorAll("[data-practice-skeleton-step]"),
      ).toHaveLength(4);
    } finally {
      if (original) mocks.loader.mockImplementation(original);
    }
  });

  it("links to practice history", async () => {
    render(await PracticePage(props()));
    expect(
      screen.getByRole("link", { name: "practice.historyLink" }),
    ).toHaveAttribute("href", "/ar/member/interviews/history");
  });

  /**
   * Prompt 61 P2.3: `?question=<slug>` is validated on the server. Before
   * prompt 61 the page ignored the parameter entirely.
   */
  it("preselects an approved, mode-mapped question validated on the server", async () => {
    mocks.practiceQuestion.mockResolvedValue({
      status: "ok",
      question: {
        id: "61000000-0000-4000-8000-000000000061",
        slug: "two-sum",
        title: "Synthetic two sum",
        mode: "technical",
      },
    });
    render(await PracticePage(props({ question: "two-sum", mode: "genai" })));
    expect(mocks.practiceQuestion).toHaveBeenCalledWith({
      slug: "two-sum",
      locale: "ar",
    });
    const passed = JSON.parse(screen.getByTestId("loader").textContent ?? "{}");
    expect(passed).toMatchObject({
      initialMode: "technical",
      question: { slug: "two-sum", mode: "technical" },
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("falls back to the picker with a notice for unavailable, unmapped, malformed or failed questions", async () => {
    for (const [input, status, expected] of [
      ["retired-question", { status: "unavailable" }, "unavailable"],
      ["policy-guidance", { status: "unmapped" }, "unmapped"],
    ] as const) {
      mocks.practiceQuestion.mockResolvedValueOnce(status);
      const view = render(await PracticePage(props({ question: input })));
      expect(screen.getByRole("status")).toHaveTextContent(
        `practice.questionNotice.${expected}`,
      );
      expect(
        within(screen.getByRole("status")).getByRole("link", {
          name: "practice.browseQuestions",
        }),
      ).toHaveAttribute("href", "/ar/questions");
      const passed = JSON.parse(
        screen.getByTestId("loader").textContent ?? "{}",
      );
      expect(passed.question).toBeNull();
      view.unmount();
    }
    mocks.practiceQuestion.mockClear();
    for (const question of ["../admin", "Bad Slug", ["a", "b"], ""]) {
      const view = render(await PracticePage(props({ question })));
      expect(screen.getByRole("status")).toHaveTextContent(
        "practice.questionNotice.unavailable",
      );
      view.unmount();
    }
    expect(mocks.practiceQuestion).not.toHaveBeenCalled();
    mocks.practiceQuestion.mockRejectedValueOnce(new Error("db down"));
    render(await PracticePage(props({ question: "two-sum" })));
    expect(screen.getByRole("status")).toHaveTextContent(
      "practice.questionNotice.unavailable",
    );
  });
});
