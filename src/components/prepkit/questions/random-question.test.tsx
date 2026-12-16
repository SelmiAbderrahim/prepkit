import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Prompt 61 P2.3: Random question sends the validated filters to the server,
 * which applies the member's last-40 window, and shows an honest exhausted
 * state instead of repeating a question.
 */
const mocks = vi.hoisted(() => ({ query: vi.fn() }));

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
vi.mock("@/lib/trpc/client", () => {
  const utils = {
    client: { companyQuestions: { randomQuestion: { query: mocks.query } } },
  };
  return { trpc: { useUtils: () => utils } };
});

import { RandomQuestion } from "./random-question";

const labels = {
  action: "random.action",
  pending: "random.pending",
  resultHeading: "random.resultHeading",
  open: "random.open",
  practice: "card.practice",
  exhaustedTitle: "random.exhaustedTitle",
  exhaustedBody: "random.exhaustedBody",
  empty: "random.empty",
  failed: "random.failed",
  memberNote: "random.memberNote",
};

beforeEach(() => mocks.query.mockReset());

describe("RandomQuestion", () => {
  it("forwards filters and shows the picked question with practice and open links", async () => {
    let resolve: (value: unknown) => void = () => {};
    mocks.query.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(
      <RandomQuestion
        locale="ar"
        filters={{ mode: "technical", topic: "graphs" }}
        labels={labels}
      />,
    );
    const button = screen.getByRole("button", { name: "random.action" });
    expect(button).toHaveAccessibleDescription("random.memberNote");
    fireEvent.click(button);
    expect(
      screen.getByRole("button", { name: "random.pending" }),
    ).toBeDisabled();
    // A second click while pending does not start another request.
    fireEvent.click(screen.getByRole("button", { name: "random.pending" }));
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledWith({
      mode: "technical",
      topic: "graphs",
    });
    resolve({
      kind: "question",
      question: {
        slug: "course-schedule",
        title: "Synthetic course schedule",
        mode: "technical",
      },
    });
    await waitFor(() =>
      expect(screen.getByText("Synthetic course schedule")).toHaveAttribute(
        "lang",
        "en",
      ),
    );
    expect(screen.getByRole("link", { name: "card.practice" })).toHaveAttribute(
      "href",
      "/ar/member/interviews?mode=technical&question=course-schedule",
    );
    expect(screen.getByRole("link", { name: "random.open" })).toHaveAttribute(
      "href",
      "/ar/questions/course-schedule",
    );
  });

  it("states an exhausted pool, an empty pool and a failure", async () => {
    render(<RandomQuestion locale="en" filters={{}} labels={labels} />);
    mocks.query.mockResolvedValueOnce({ kind: "exhausted", total: 3 });
    fireEvent.click(screen.getByRole("button", { name: "random.action" }));
    await waitFor(() =>
      expect(screen.getByText("random.exhaustedTitle")).toBeVisible(),
    );
    expect(screen.getByText("random.exhaustedBody")).toBeVisible();
    mocks.query.mockResolvedValueOnce({ kind: "empty" });
    fireEvent.click(screen.getByRole("button", { name: "random.action" }));
    await waitFor(() => expect(screen.getByText("random.empty")).toBeVisible());
    mocks.query.mockRejectedValueOnce(new Error("relation secret"));
    fireEvent.click(screen.getByRole("button", { name: "random.action" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("random.failed"),
    );
    expect(document.body.innerHTML).not.toContain("secret");
  });
});
