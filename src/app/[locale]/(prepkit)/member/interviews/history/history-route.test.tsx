import { render, screen, within } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Prompt 61 P2.11: practice history. Before prompt 61 there was no
 * `/member/interviews/history` route, no paging, and no resume or report
 * links; trends did not exist.
 */
const mocks = vi.hoisted(() => ({
  eyebrow: null as unknown,
  viewer: vi.fn(),
  history: vi.fn(),
  trends: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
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
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({
    account: { interviewHistory: mocks.history, interviewTrends: mocks.trends },
  }),
}));
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: mocks.viewer,
}));
vi.mock("@/components/prepkit/shell/page-header", () => ({
  ShellPageHeader: ({
    title,
    eyebrow,
  }: {
    title: string;
    eyebrow?: React.ReactNode;
  }) => {
    mocks.eyebrow = eyebrow;
    return <h1>{title}</h1>;
  },
}));
vi.mock("@/components/prepkit/member/list-actions", () => ({
  DeleteSessionButton: (props: { sessionId: string; describedBy: string }) => (
    <button
      type="button"
      data-testid="delete-session"
      data-session={props.sessionId}
      aria-describedby={props.describedBy}
    >
      delete
    </button>
  ),
}));

import PracticeHistoryPage, { generateMetadata } from "./page";

async function resolve(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!React.isValidElement(node)) return node;
  if (typeof node.type === "function") {
    const component = node.type as (
      props: unknown,
    ) => React.ReactNode | Promise<React.ReactNode>;
    const out = await resolve(await component(node.props));
    // Keep the caller's key, or React warns about the resolved list.
    return node.key !== null && React.isValidElement(out)
      ? React.cloneElement(out, { key: node.key })
      : out;
  }
  const props = node.props as { children?: React.ReactNode };
  return React.cloneElement(node, {}, await resolve(props.children));
}

const props = (query: Record<string, string | string[] | undefined> = {}) => ({
  params: Promise.resolve({ locale: "en" }),
  searchParams: Promise.resolve(query),
});

async function renderPage(
  query: Record<string, string | string[] | undefined> = {},
) {
  const page = await PracticeHistoryPage(props(query));
  return render((await resolve(page)) as React.ReactElement);
}

const criteria = (correctness: number | null) => [
  {
    key: "correctness",
    assessed: correctness !== null,
    score: correctness,
  },
  { key: "communication", assessed: false, score: null },
];

const sessions = [
  {
    id: "61000000-0000-4000-8000-0000000000a1",
    mode: "technical",
    status: "active",
    startedAt: "2026-09-30T10:00:00.000Z",
    endedAt: null,
    question: { slug: "two-sum", title: "Synthetic two sum" },
    report: null,
  },
  {
    id: "61000000-0000-4000-8000-0000000000a2",
    mode: "behavioral",
    status: "completed",
    startedAt: "2026-09-29T10:00:00.000Z",
    endedAt: "2026-09-29T11:00:00.000Z",
    question: null,
    report: { criteria: criteria(3) },
  },
  {
    id: "61000000-0000-4000-8000-0000000000a3",
    mode: "genai",
    status: "abandoned",
    startedAt: "2026-09-28T10:00:00.000Z",
    endedAt: "2026-09-28T10:30:00.000Z",
    report: null,
  },
];

const point = (date: string, correctness: number | null) => ({
  sessionId: `s-${date}`,
  date,
  scores: {
    correctness,
    communication: null,
    tradeoffs: 2,
    ai_fluency: null,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer.mockResolvedValue({ status: "member", userId: "member-61" });
  mocks.history.mockResolvedValue({ items: sessions, nextCursor: "next-page" });
  mocks.trends.mockResolvedValue({ groups: [] });
});

describe("practice history route", () => {
  it("uses private member metadata", async () => {
    const metadata = await generateMetadata(props());
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(metadata.alternates?.canonical).toBe(
      "/en/member/interviews/history",
    );
  });

  it("lists owned sessions with resume, feedback, transcript and delete actions", async () => {
    await renderPage();
    expect(mocks.history).toHaveBeenCalledWith({});
    const rows = screen.getAllByRole("listitem");
    const [active, completed, abandoned] = rows.map((row) => within(row));
    expect(
      active?.getByRole("link", {
        name: "prepkit.member.history.actions.resume",
      }),
    ).toHaveAttribute(
      "href",
      `/en/member/interviews?session=${sessions[0]?.id}`,
    );
    expect(
      active?.getByRole("link", { name: "Synthetic two sum" }),
    ).toHaveAttribute("href", "/en/questions/two-sum");
    expect(
      completed?.getByRole("link", {
        name: "prepkit.member.history.actions.report",
      }),
    ).toHaveAttribute(
      "href",
      `/en/member/interviews?session=${sessions[1]?.id}`,
    );
    // Not assessed is written out, never shown as a zero.
    expect(completed?.getByText("prepkit.interview.notAssessed")).toBeVisible();
    expect(completed?.queryByText(/score":0/)).toBeNull();
    expect(
      abandoned?.getByRole("link", {
        name: "prepkit.member.history.actions.open",
      }),
    ).toBeVisible();
    expect(screen.getAllByTestId("delete-session")).toHaveLength(3);
    expect(
      screen.getByRole("link", { name: "prepkit.member.history.older" }),
    ).toHaveAttribute("href", "/en/member/interviews/history?cursor=next-page");
    expect(
      screen.queryByRole("link", { name: "prepkit.member.history.newest" }),
    ).toBeNull();
  });

  it("pages with an opaque cursor and falls back to the newest page for a forged one", async () => {
    mocks.history.mockResolvedValueOnce({ items: sessions, nextCursor: null });
    let view = await renderPage({ cursor: "valid-cursor" });
    expect(mocks.history).toHaveBeenCalledWith({ cursor: "valid-cursor" });
    expect(
      screen.getByRole("link", { name: "prepkit.member.history.newest" }),
    ).toHaveAttribute("href", "/en/member/interviews/history");
    expect(screen.queryByRole("status")).toBeNull();
    view.unmount();

    mocks.history
      .mockRejectedValueOnce(new Error("BAD_REQUEST"))
      .mockResolvedValueOnce({ items: sessions, nextCursor: null });
    view = await renderPage({ cursor: "forged" });
    expect(screen.getByRole("status")).toHaveTextContent(
      "prepkit.member.history.cursorInvalid",
    );
    expect(mocks.history).toHaveBeenLastCalledWith({});
    view.unmount();

    for (const cursor of [["a", "b"], "c".repeat(201)]) {
      view = await renderPage({ cursor });
      expect(screen.getByRole("status")).toHaveTextContent(
        "prepkit.member.history.cursorInvalid",
      );
      expect(mocks.history).toHaveBeenLastCalledWith({});
      view.unmount();
    }
  });

  it("renders empty and load-error states", async () => {
    mocks.history.mockResolvedValue({ items: [], nextCursor: null });
    let view = await renderPage();
    expect(screen.getByText("prepkit.member.history.emptyTitle")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "prepkit.member.history.emptyAction" }),
    ).toHaveAttribute("href", "/en/member/interviews");
    view.unmount();
    mocks.history.mockRejectedValue(new Error("db down"));
    view = await renderPage();
    expect(
      screen.getByText("prepkit.member.history.loadErrorTitle"),
    ).toBeVisible();
    view.unmount();
  });

  it("shows trends with gaps, a table equivalent, and empty, single and error states", async () => {
    mocks.trends.mockResolvedValue({
      groups: [
        {
          mode: "technical",
          rubricVersion: 1,
          points: [
            point("2026-09-01T00:00:00.000Z", 2),
            point("2026-09-02T00:00:00.000Z", null),
            point("2026-09-03T00:00:00.000Z", 4),
          ],
        },
        {
          mode: "behavioral",
          rubricVersion: 1,
          points: [point("2026-09-04T00:00:00.000Z", 3)],
        },
      ],
    });
    let view = await renderPage();
    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(2);
    // The table reflows (fixed layout) instead of scrolling sideways, so no
    // unfocusable scroll region exists (axe scrollable-region-focusable).
    expect(tables[0]).toHaveClass("table-fixed");
    expect(tables[0]?.className).not.toMatch(/min-w-/);
    expect(
      (tables[0] as HTMLElement).parentElement?.className ?? "",
    ).not.toMatch(/overflow-x-auto/);
    const technical = within(tables[0] as HTMLElement);
    expect(technical.getAllByRole("row")).toHaveLength(4);
    // The middle report has no correctness evidence: a written gap, not 0.
    const middle = technical.getAllByRole("row")[2] as HTMLElement;
    expect(
      within(middle).getAllByText("prepkit.member.history.trends.gap"),
    ).toHaveLength(3);
    expect(middle).not.toHaveTextContent('"score":0');
    // Technical correctness: mean of 2 and 4 only; the gap is not a zero.
    expect(
      screen.getAllByText(
        'prepkit.member.history.trends.average {"value":"3"}',
      ),
    ).toHaveLength(2);
    // Only the two trade-off rows average 2; a zero-filled gap would add a third.
    expect(
      screen.getAllByText(
        'prepkit.member.history.trends.average {"value":"2"}',
      ),
    ).toHaveLength(2);
    expect(
      screen.getAllByText("prepkit.member.history.trends.averageNone").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText("prepkit.member.history.trends.single"),
    ).toBeVisible();
    for (const svg of document.querySelectorAll("[data-sparkline]"))
      expect(svg).toHaveAttribute("aria-hidden", "true");
    view.unmount();

    mocks.trends.mockResolvedValue({ groups: [] });
    view = await renderPage();
    expect(
      screen.getByText("prepkit.member.history.trends.emptyTitle"),
    ).toBeVisible();
    view.unmount();

    mocks.trends.mockRejectedValue(new Error("db down"));
    view = await renderPage();
    expect(
      screen.getByText("prepkit.member.history.trends.error"),
    ).toBeVisible();
    view.unmount();
  });

  it("renders nothing for a non-member viewer", async () => {
    mocks.viewer.mockResolvedValue({ status: "guest" });
    expect(await PracticeHistoryPage(props())).toBeNull();
    expect(mocks.history).not.toHaveBeenCalled();
  });
  it("leads back to Practice with a breadcrumb (P2-5)", async () => {
    mocks.history.mockResolvedValue({ items: [], nextCursor: null });
    await renderPage();
    render(<div>{mocks.eyebrow as React.ReactNode}</div>);
    const nav = screen.getByRole("navigation", {
      name: "prepkit.ui.breadcrumb.label",
    });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      // Prompt 70 P2-9: a trail starts at the sidebar section it sits below.
      ["prepkit.shell.member.interviews", "/en/member/interviews"],
    ]);
    expect(
      within(nav).getByText("prepkit.member.history.title"),
    ).toHaveAttribute("aria-current", "page");
  });
});
