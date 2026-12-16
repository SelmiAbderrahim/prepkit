import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type SavedTab, SavedTabs } from "./saved-tabs";

/**
 * Prompt 62 P2-3: the Saved tabs switch on the client without a server
 * round trip, keep the URL in step, and stay plain links before hydration.
 */
const tabs: SavedTab[] = [
  { id: "all", href: "/en/member/saved", label: "All", count: 2 },
  {
    id: "company",
    href: "/en/member/saved?type=company",
    label: "Companies",
    count: 1,
  },
  {
    id: "roadmap",
    href: "/en/member/saved?type=roadmap",
    label: "Roadmaps",
    count: 1,
  },
];
const panels = {
  all: <p>All items</p>,
  company: <p>Company items</p>,
  roadmap: <p>No saved roadmaps yet</p>,
};

function renderTabs(initial = "all", dir: "ltr" | "rtl" = "ltr") {
  return render(
    <div dir={dir}>
      <SavedTabs
        label="Filter saved items"
        tabs={tabs}
        initial={initial}
        panels={panels}
      />
    </div>,
  );
}
const panel = (id: string) =>
  document.querySelector(`[data-saved-panel="${id}"]`) as HTMLElement;

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("SavedTabs", () => {
  it("renders every panel with only the requested one visible, and real links", () => {
    renderTabs("company");
    expect(panel("company")).not.toHaveAttribute("hidden");
    expect(panel("all")).toHaveAttribute("hidden");
    expect(panel("roadmap")).toHaveAttribute("hidden");
    // The hidden wrapper carries no display utility that could undo it.
    expect(panel("all").className).toBe("");
    const nav = screen.getByRole("navigation", { name: "Filter saved items" });
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      tabs.map((tab) => tab.href),
    );
    expect(screen.getByRole("link", { name: /Companies/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("switches instantly on click and records the URL", () => {
    const push = vi.spyOn(window.history, "pushState");
    renderTabs();
    fireEvent.click(screen.getByRole("link", { name: /Roadmaps/ }));
    expect(panel("roadmap")).not.toHaveAttribute("hidden");
    expect(panel("all")).toHaveAttribute("hidden");
    expect(screen.getByText("No saved roadmaps yet")).toBeVisible();
    expect(screen.getByRole("link", { name: /Roadmaps/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: /All/ })).not.toHaveAttribute(
      "aria-current",
    );
    expect(push).toHaveBeenCalledWith(
      null,
      "",
      "/en/member/saved?type=roadmap",
    );
    expect(window.location.search).toBe("?type=roadmap");
    push.mockRestore();
  });

  it("leaves modified clicks to the browser", () => {
    const push = vi.spyOn(window.history, "pushState");
    renderTabs();
    const link = screen.getByRole("link", { name: /Companies/ });
    // Record what the component decided, then stop jsdom's navigation.
    const seen: boolean[] = [];
    const record = (event: Event) => {
      seen.push(event.defaultPrevented);
      event.preventDefault();
    };
    document.addEventListener("click", record);
    for (const modifier of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
    ]) {
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ...modifier,
      });
      link.dispatchEvent(event);
    }
    document.removeEventListener("click", record);
    expect(seen).toEqual([false, false, false]);
    expect(push).not.toHaveBeenCalled();
    expect(panel("all")).not.toHaveAttribute("hidden");
    push.mockRestore();
  });

  it("follows Back and Forward, ignoring unknown types", () => {
    renderTabs();
    act(() => {
      window.history.pushState(null, "", "/en/member/saved?type=company");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(panel("company")).not.toHaveAttribute("hidden");
    act(() => {
      window.history.pushState(null, "", "/en/member/saved?type=bogus");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(panel("all")).not.toHaveAttribute("hidden");
  });

  it("works the same under RTL", () => {
    renderTabs("all", "rtl");
    fireEvent.click(screen.getByRole("link", { name: /Companies/ }));
    expect(panel("company")).not.toHaveAttribute("hidden");
    expect(screen.getByText("Company items")).toBeVisible();
  });
});
