import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const member = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({ account: { updateLocale: { mutate: member.mutate } } }),
  memberRequestId: () => "request-62-locale",
}));

const nav = vi.hoisted(() => ({
  pathname: "/en/search" as string | null,
  query: "q=graph&category=algorithms" as string | null,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () =>
    nav.query === null ? null : new URLSearchParams(nav.query),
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
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: React.PropsWithChildren) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({
    children,
    asChild,
    ...props
  }: React.PropsWithChildren<
    React.ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean }
  >) =>
    asChild ? (
      children
    ) : (
      <button type="button" {...props}>
        {children}
      </button>
    ),
  DropdownMenuContent: ({ children }: React.PropsWithChildren) => (
    <div role="menu">{children}</div>
  ),
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuItem: ({ children }: React.PropsWithChildren) => (
    <>
      {React.isValidElement<{ role?: string }>(children)
        ? React.cloneElement(children, { role: "menuitem" })
        : children}
    </>
  ),
}));

import {
  LocaleCookieSync,
  PkLocaleList,
  PkLocaleMenu,
  PkNavLink,
  PkSignInLink,
  isCurrentHref,
} from "./client-leaves";

const assign = vi.fn();
const originalLocation = window.location;

function clearCookie() {
  document.cookie = "NEXT_LOCALE=; Path=/; Max-Age=0";
}

beforeEach(() => {
  nav.pathname = "/en/search";
  nav.query = "q=graph&category=algorithms";
  member.mutate.mockReset().mockResolvedValue({ locale: "fr" });
  assign.mockReset();
  clearCookie();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...originalLocation, protocol: "http:", assign },
  });
});

afterAll(() => {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: originalLocation,
  });
});

describe("shell client navigation leaves", () => {
  it("preserves route and filters through every locale", () => {
    render(
      <PkLocaleMenu
        locale="en"
        label="Change language"
        currentLabel="current"
        browserLabel="Use browser language"
      />,
    );
    expect(
      screen.getByRole("button", { name: /^Change language/ }),
    ).toBeInTheDocument();
    const links = screen.getAllByRole("menuitem");
    // Eight languages plus "Use browser language" (P1-1).
    expect(links).toHaveLength(9);
    expect(
      screen.getByRole("menuitem", { name: "Use browser language" }),
    ).toHaveAttribute("href", "/search?q=graph&category=algorithms");
    expect(screen.getByRole("menuitem", { name: /Deutsch/ })).toHaveAttribute(
      "href",
      "/de/search?q=graph&category=algorithms",
    );
    expect(screen.getByRole("menuitem", { name: /English/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(
      screen
        .getByRole("menuitem", { name: /العربية/ })
        .querySelector("[dir=rtl]"),
    ).toBeTruthy();
  });

  it("stores a visitor's choice in the cookie and never calls the profile (P1-1)", async () => {
    render(
      <PkLocaleMenu
        locale="en"
        label="Change language"
        currentLabel="current"
        browserLabel="Use browser language"
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: /Français/ }));
    });
    expect(document.cookie).toContain("NEXT_LOCALE=fr");
    expect(member.mutate).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith(
      "/fr/search?q=graph&category=algorithms",
    );
  });

  it("saves a signed-in member's choice to the profile before switching (P1-1)", async () => {
    render(
      <PkLocaleMenu
        locale="en"
        member
        label="Change language"
        currentLabel="current"
        browserLabel="Use browser language"
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: /Français/ }));
    });
    expect(member.mutate).toHaveBeenCalledWith({
      locale: "fr",
      requestId: "request-62-locale",
    });
    expect(assign).toHaveBeenCalledWith(
      "/fr/search?q=graph&category=algorithms",
    );
    // "Use browser language" clears both and lets the bare URL decide.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("menuitem", { name: "Use browser language" }),
      );
    });
    expect(member.mutate).toHaveBeenLastCalledWith({
      locale: null,
      requestId: "request-62-locale",
    });
    expect(document.cookie).not.toContain("NEXT_LOCALE=");
    expect(assign).toHaveBeenLastCalledWith(
      "/search?q=graph&category=algorithms",
    );
  });

  it("still switches when the profile save fails", async () => {
    member.mutate.mockRejectedValue(new Error("offline"));
    render(
      <PkLocaleList
        locale="ar"
        member
        label="Language"
        currentLabel="current"
        browserLabel="Use browser language"
      />,
    );
    expect(screen.getByRole("link", { name: /العربية/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    for (const link of screen.getAllByRole("link"))
      expect(link).toHaveClass("min-h-11");
    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: /日本語/ }));
    });
    expect(assign).toHaveBeenCalledWith(
      "/ja/search?q=graph&category=algorithms",
    );
  });

  it("copies the profile locale into this device's cookie", () => {
    const { rerender } = render(<LocaleCookieSync locale={null} />);
    expect(document.cookie).not.toContain("NEXT_LOCALE=");
    rerender(<LocaleCookieSync locale="de" />);
    expect(document.cookie).toContain("NEXT_LOCALE=de");
  });

  it("matches search and category links by query (P2-14)", () => {
    const search = new URLSearchParams("category=algorithms");
    const opts = { exact: true, matchQuery: true };
    expect(
      isCurrentHref(
        "/en/search?category=algorithms",
        "/en/search",
        search,
        opts,
      ),
    ).toBe(true);
    expect(isCurrentHref("/en/search", "/en/search", search, opts)).toBe(false);
    expect(
      isCurrentHref("/en/search", "/en/search", new URLSearchParams(), opts),
    ).toBe(true);
    expect(isCurrentHref("/en/roadmaps", "/en/roadmaps/x", null)).toBe(true);
  });

  it("builds a sign-in URL from the validated current location", () => {
    render(<PkSignInLink locale="en" label="Sign in" className="custom" />);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/en/sign-in?next=%2Fen%2Fsearch%3Fq%3Dgraph%26category%3Dalgorithms",
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveClass("custom");
  });

  it("marks exact and descendant navigation without false prefix matches", () => {
    const { rerender } = render(
      <PkNavLink
        href="/en/search"
        exact
        className="base"
        activeClassName="active"
      >
        Search
      </PkNavLink>,
    );
    expect(screen.getByRole("link", { name: "Search" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Search" })).toHaveClass(
      "base",
      "active",
    );
    nav.pathname = "/en/member/settings";
    rerender(
      <PkNavLink href="/en/member" activeClassName="active">
        Member
      </PkNavLink>,
    );
    expect(screen.getByRole("link", { name: "Member" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    nav.pathname = "/en/membership";
    rerender(
      <PkNavLink href="/en/member" activeClassName="active">
        Member
      </PkNavLink>,
    );
    expect(screen.getByRole("link", { name: "Member" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("falls back safely when navigation hooks have no location", () => {
    nav.pathname = null;
    nav.query = null;
    render(
      <>
        <PkSignInLink locale="en" label="Sign in" />
        <PkNavLink href="/en/search">Search</PkNavLink>
      </>,
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/en/sign-in?next=%2Fen",
    );
    expect(screen.getByRole("link", { name: "Search" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
