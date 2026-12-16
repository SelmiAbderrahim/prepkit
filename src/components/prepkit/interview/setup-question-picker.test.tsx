import type { PracticeQuestion } from "@/lib/prepkit/question-modes";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  random: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join("/")}` : key,
}));
vi.mock("@/components/prepkit/button", () => ({
  PkButton: ({
    variant: _variant,
    ...props
  }: React.ComponentProps<"button"> & { variant?: string }) => (
    <button type="button" {...props} />
  ),
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        companyQuestions: { randomQuestion: { query: mocks.random } },
      },
    }),
    companyQuestions: { questionCatalog: { useQuery: mocks.query } },
  },
}));

import { SetupQuestionPicker } from "./setup-question-picker";

const item = (id: string, title: string, mode: string | null) => ({
  id,
  slug: title.toLowerCase().replace(/\s+/g, "-"),
  title,
  mode,
  license: "cc-by-4.0",
  attribution: { party: "Synthetic Author", sourceUrl: "https://x.invalid" },
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.query.mockImplementation(({ page }: { page: number }) => ({
    data: {
      items: [
        item(
          `61000000-0000-4000-8000-00000000000${page}`,
          `Page ${page}`,
          "genai",
        ),
        item("61000000-0000-4000-8000-000000000009", "Unmapped", null),
      ],
      total: 30,
      page,
      pageCount: 2,
    },
    isError: false,
    refetch: mocks.refetch,
  }));
});

describe("practice question picker (prompt 61 P2.2)", () => {
  it("lists only questions of the mode with credit, and pages through the catalog", () => {
    const onPick = vi.fn();
    render(
      <SetupQuestionPicker mode="genai" selected={null} onPick={onPick} />,
    );
    expect(mocks.query).toHaveBeenLastCalledWith(
      { mode: "genai", page: 1 },
      expect.objectContaining({ retry: false }),
    );
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    expect(screen.getByText("Page 1")).toHaveAttribute("lang", "en");
    // Registry license names stay in their official form.
    expect(
      screen.getByText(
        "setupFlow.picker.credit:Synthetic Author/Creative Commons Attribution 4.0 International",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "setupFlow.picker.previous" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.picker.next" }),
    );
    expect(mocks.query).toHaveBeenLastCalledWith(
      { mode: "genai", page: 2 },
      expect.anything(),
    );
    expect(screen.getByText("setupFlow.picker.page:2/2")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "setupFlow.picker.next" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Page 2/ }));
    expect(onPick).toHaveBeenCalledWith({
      id: "61000000-0000-4000-8000-000000000002",
      slug: "page-2",
      title: "Page 2",
      mode: "genai",
    });
    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.picker.previous" }),
    );
    expect(screen.getByText("setupFlow.picker.page:1/2")).toBeVisible();
  });

  it("shows loading, empty and retryable error states", () => {
    mocks.query.mockReturnValueOnce({ data: undefined, isError: false });
    const view = render(
      <SetupQuestionPicker mode="technical" selected={null} onPick={vi.fn()} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "setupFlow.picker.loading",
    );
    view.unmount();
    mocks.query.mockReturnValueOnce({
      data: { items: [], total: 0, page: 1, pageCount: 0 },
      isError: false,
    });
    const empty = render(
      <SetupQuestionPicker mode="technical" selected={null} onPick={vi.fn()} />,
    );
    expect(screen.getByText("setupFlow.picker.empty")).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    empty.unmount();
    mocks.query.mockReturnValueOnce({
      data: undefined,
      isError: true,
      refetch: mocks.refetch,
    });
    render(
      <SetupQuestionPicker mode="technical" selected={null} onPick={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "setupFlow.picker.error",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.picker.retry" }),
    );
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it("reports empty, failed and off-mode random results honestly, and ignores double presses", async () => {
    const onPick = vi.fn();
    render(
      <SetupQuestionPicker mode="genai" selected={null} onPick={onPick} />,
    );
    const random = screen.getByRole("button", {
      name: "setupFlow.picker.random",
    });
    mocks.random.mockResolvedValueOnce({ kind: "empty" });
    await act(async () => fireEvent.click(random));
    expect(screen.getAllByText("setupFlow.picker.empty").length).toBe(1);
    mocks.random.mockRejectedValueOnce(new Error("offline"));
    await act(async () => fireEvent.click(random));
    expect(screen.getByText("setupFlow.picker.failed")).toBeVisible();
    // A result for another mode is never accepted as this mode's question.
    mocks.random.mockResolvedValueOnce({
      kind: "question",
      question: item(
        "61000000-0000-4000-8000-000000000005",
        "Other",
        "technical",
      ),
    });
    await act(async () => fireEvent.click(random));
    expect(onPick).not.toHaveBeenCalled();
    let settle: ((value: unknown) => void) | undefined;
    mocks.random.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    fireEvent.click(random);
    expect(
      screen.getByRole("button", { name: "setupFlow.picker.randomPending" }),
    ).toHaveAttribute("aria-busy", "true");
    fireEvent.click(
      screen.getByRole("button", { name: "setupFlow.picker.randomPending" }),
    );
    expect(mocks.random).toHaveBeenCalledTimes(4);
    await act(async () =>
      settle?.({
        kind: "question",
        question: item("61000000-0000-4000-8000-000000000006", "Mine", "genai"),
      }),
    );
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Mine", mode: "genai" }),
    );
  });
});

describe("catalog search, filters and random jump (prompt 62 P1-5)", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.removeAttribute("dir");
  });

  function Harness({ initial = null }: { initial?: PracticeQuestion | null }) {
    const [selected, setSelected] = useState<PracticeQuestion | null>(initial);
    return (
      <SetupQuestionPicker
        mode="technical"
        selected={selected}
        onPick={setSelected}
      />
    );
  }

  it("searches titles after a pause and narrows by difficulty and topic, in RTL too", () => {
    vi.useFakeTimers();
    document.documentElement.setAttribute("dir", "rtl");
    render(<Harness />);
    const search = screen.getByRole("searchbox", {
      name: "setupFlow.picker.search",
    });
    // Logical padding and icon position, so RTL mirrors them.
    expect(search).toHaveClass("ps-9");
    expect(search.previousElementSibling).toHaveClass("start-3");
    fireEvent.change(search, { target: { value: "  two sum " } });
    expect(mocks.query).not.toHaveBeenCalledWith(
      expect.objectContaining({ query: "two sum" }),
      expect.anything(),
    );
    act(() => vi.advanceTimersByTime(300));
    expect(mocks.query).toHaveBeenLastCalledWith(
      { mode: "technical", query: "two sum", page: 1 },
      expect.anything(),
    );
    fireEvent.change(screen.getByLabelText("difficulty"), {
      target: { value: "hard" },
    });
    expect(mocks.query).toHaveBeenLastCalledWith(
      { mode: "technical", query: "two sum", difficulty: "hard", page: 1 },
      expect.anything(),
    );
    const topic = screen.getByLabelText("topic");
    // Only the topics of this mode are offered.
    expect(
      Array.from(topic.querySelectorAll("option")).map(
        (option) => option.value,
      ),
    ).toContain("arrays");
    expect(
      Array.from(topic.querySelectorAll("option")).map(
        (option) => option.value,
      ),
    ).not.toContain("behavioral");
    fireEvent.change(topic, { target: { value: "graphs" } });
    expect(mocks.query).toHaveBeenLastCalledWith(
      {
        mode: "technical",
        query: "two sum",
        difficulty: "hard",
        topic: "graphs",
        page: 1,
      },
      expect.anything(),
    );
  });

  it("says no question matches the filters instead of the empty-catalog text", () => {
    mocks.query.mockImplementation(() => ({
      data: { items: [], total: 0, page: 1, pageCount: 0 },
      isError: false,
    }));
    render(<Harness />);
    expect(screen.getByText("setupFlow.picker.empty")).toBeVisible();
    fireEvent.change(screen.getByLabelText("difficulty"), {
      target: { value: "easy" },
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "setupFlow.picker.noMatches",
    );
  });

  it("selects a random question, opens its page, scrolls it into view and focuses it", async () => {
    const target = "61000000-0000-4000-8000-000000000042";
    mocks.query.mockImplementation(
      ({ page, around }: { page: number; around?: string }) => {
        const shown = around === target ? 3 : page;
        return {
          data: {
            items: [
              item(
                `61000000-0000-4000-8000-00000000000${shown}`,
                `Page ${shown}`,
                "technical",
              ),
              ...(shown === 3 ? [item(target, "Picked", "technical")] : []),
            ],
            total: 60,
            page: shown,
            pageCount: 3,
          },
          isError: false,
          refetch: mocks.refetch,
        };
      },
    );
    const scroll = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      render(<Harness />);
      fireEvent.change(screen.getByLabelText("difficulty"), {
        target: { value: "medium" },
      });
      mocks.random.mockResolvedValueOnce({
        kind: "question",
        question: item(target, "Picked", "technical"),
      });
      await act(async () =>
        fireEvent.click(
          screen.getByRole("button", { name: "setupFlow.picker.random" }),
        ),
      );
      // Random honours the current filters.
      expect(mocks.random).toHaveBeenCalledWith({
        mode: "technical",
        difficulty: "medium",
      });
      expect(mocks.query).toHaveBeenLastCalledWith(
        { mode: "technical", difficulty: "medium", page: 1, around: target },
        expect.anything(),
      );
      expect(screen.getByText("setupFlow.picker.page:3/3")).toBeVisible();
      const radio = screen.getByRole("radio", { name: /Picked/ });
      expect(radio).toBeChecked();
      expect(radio).toHaveFocus();
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(radio.closest("label"));
      expect(scroll.mock.calls[0]?.[0]).toMatchObject({ block: "center" });
      expect(
        document.querySelector("[data-practice-random-picked]"),
      ).toHaveTextContent("setupFlow.picker.picked Picked");
      // Paging away leaves the jump behind.
      fireEvent.click(
        screen.getByRole("button", { name: "setupFlow.picker.previous" }),
      );
      expect(mocks.query).toHaveBeenLastCalledWith(
        { mode: "technical", difficulty: "medium", page: 2 },
        expect.anything(),
      );
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("opens on the page that holds a preselected question", () => {
    const chosen = {
      id: "61000000-0000-4000-8000-000000000077",
      slug: "chosen",
      title: "Chosen",
      mode: "technical" as const,
    };
    render(<Harness initial={chosen} />);
    expect(mocks.query).toHaveBeenCalledWith(
      { mode: "technical", page: 1, around: chosen.id },
      expect.anything(),
    );
  });
});
