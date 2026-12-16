import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/en/search", query: "q=graph" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({
    open,
    onOpenChange,
    children,
  }: React.PropsWithChildren<{
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }>) => (
    <div data-open={open}>
      <button type="button" onClick={() => onOpenChange(true)}>
        open-fixture
      </button>
      {children}
    </div>
  ),
  SheetTrigger: ({
    children,
    asChild,
    ...props
  }: React.PropsWithChildren<{ asChild?: boolean }>) =>
    asChild && React.isValidElement(children) ? (
      React.cloneElement(children, props)
    ) : (
      <button type="button" {...props}>
        {children}
      </button>
    ),
  SheetContent: ({
    children,
    side,
    closeLabel: _close,
    ...props
  }: React.PropsWithChildren<{ side: string; closeLabel: string }>) => (
    <aside data-side={side} {...props}>
      {children}
    </aside>
  ),
  SheetTitle: ({ children, ...props }: React.PropsWithChildren) => (
    <h2 {...props}>{children}</h2>
  ),
  SheetDescription: ({ children, ...props }: React.PropsWithChildren) => (
    <p {...props}>{children}</p>
  ),
}));

import { MobileMenu } from "./mobile-menu";

beforeEach(() => {
  nav.pathname = "/en/search";
  nav.query = "q=graph";
});

describe("responsive drawers", () => {
  it("renders an icon-only logical-start menu and closes after route navigation", async () => {
    const { rerender } = render(
      <MobileMenu
        label="Menu"
        title="Categories"
        description="Choose"
        closeLabel="Close"
      >
        <a href="/next">Next</a>
      </MobileMenu>,
    );
    expect(screen.getByRole("button", { name: "Menu" })).toBeVisible();
    expect(screen.getByRole("complementary")).toHaveAttribute(
      "data-side",
      "start",
    );
    fireEvent.click(screen.getByRole("button", { name: "open-fixture" }));
    expect(
      screen.getByRole("button", { name: "open-fixture" }).parentElement,
    ).toHaveAttribute("data-open", "true");
    nav.pathname = "/en/member";
    rerender(
      <MobileMenu
        label="Menu"
        title="Categories"
        description="Choose"
        closeLabel="Close"
      >
        <a href="/next">Next</a>
      </MobileMenu>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "open-fixture" }).parentElement,
      ).toHaveAttribute("data-open", "false"),
    );
  });

  it("supports a visible trigger and end-side menu", () => {
    render(
      <MobileMenu
        label="More"
        title="More"
        description="More links"
        closeLabel="Close"
        side="end"
        triggerContent={<span>Visible More</span>}
      >
        <p>Links</p>
      </MobileMenu>,
    );
    expect(
      screen.getByText("Visible More").closest("button"),
    ).not.toHaveAttribute("aria-label");
    expect(screen.getByRole("complementary")).toHaveAttribute(
      "data-side",
      "end",
    );
  });
});
