import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EmptyState, type EmptyStateIcon } from "./empty-state";

const ICONS: EmptyStateIcon[] = [
  "bookmark",
  "roadmap",
  "chat",
  "ticket",
  "search",
  "inbox",
  "progress",
  "chart",
];

describe("EmptyState (SF.7)", () => {
  it.each(ICONS)("renders a decorative %s icon with the copy", (icon) => {
    const { container } = render(
      <EmptyState icon={icon} title="Nothing saved yet" description="Body" />,
    );
    expect(container.firstElementChild).toHaveAttribute(
      "data-empty-state",
      icon,
    );
    expect(container.querySelector("svg")?.closest("[aria-hidden]")).not.toBe(
      null,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Nothing saved yet" }),
    ).toBeVisible();
    expect(screen.getByText("Body")).toBeVisible();
  });

  it("renders actions in order and never claims a live region", () => {
    render(
      <EmptyState
        title="No requests yet"
        headingLevel={3}
        action={<a href="/new">New request</a>}
        secondaryAction={<a href="/all">Show all</a>}
      />,
    );
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(
      "No requests yet",
    );
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      ["New request", "Show all"],
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("drops the card frame when compact and stays logical in RTL", () => {
    const { container } = render(
      <div dir="rtl">
        <EmptyState compact title="لم تحفظ أي شيء بعد." icon="bookmark" />
      </div>,
    );
    const root = container.querySelector("[data-empty-state]");
    expect(root).not.toHaveClass("border");
    expect(root).toHaveClass("items-start");
    // No physical left/right utilities, so RTL mirrors by itself.
    expect(container.innerHTML).not.toMatch(
      /\b(?:ml|mr|pl|pr|left|right|text-left|text-right)-/,
    );
  });
});
