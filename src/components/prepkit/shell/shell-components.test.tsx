import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  source: undefined as string | undefined,
  support: undefined as string | undefined,
  report: vi.fn(),
  supportCount: vi.fn().mockResolvedValue(3),
  guides: vi.fn(),
  /** Prompt 70 P1-2: the session a header island sees after hydration. */
  member: false,
}));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async ({ namespace }: { namespace: string }) =>
    Object.assign((key: string) => `${namespace}.${key}`, {
      rich: (
        key: string,
        tags: Record<string, (chunks: React.ReactNode) => React.ReactNode>,
      ) => (
        <>
          {`${namespace}.${key}`}
          {Object.values(tags).map((tag) => tag(key))}
        </>
      ),
    }),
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
  usePathname: () => "/en/member",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({
    support: { needsReplyCount: mocks.supportCount },
  }),
}));
vi.mock("@/lib/env", () => ({
  env: {
    get PREPKIT_SOURCE_REPOSITORY_URL() {
      return mocks.source;
    },
    get PREPKIT_SUPPORT_EMAIL() {
      return mocks.support;
    },
  },
}));
vi.mock("./theme-toggle", () => ({
  PkThemeToggle: () => <button type="button">Theme</button>,
  PublicThemeToggle: () => <button type="button">Theme</button>,
  PkThemeRadios: ({ legend }: { legend: string }) => (
    <fieldset>
      <legend>{legend}</legend>
    </fieldset>
  ),
}));
vi.mock("../search-bar", () => ({
  SearchBar: ({ id }: { id: string }) => <form role="search" id={id} />,
}));
vi.mock("./client-leaves", () => ({
  PkLocaleMenu: ({ label }: { label: string }) => (
    <button type="button">{label}</button>
  ),
  PkLocaleList: ({ label }: { label: string }) => (
    <ul aria-label={label}>
      <li>
        <a href="/fr">Français</a>
      </li>
    </ul>
  ),
  LocaleCookieSync: ({ locale }: { locale: string | null }) => (
    <span data-locale-sync={locale ?? ""} />
  ),
  PkSignInLink: ({ label }: { label: string }) => (
    <a href="/sign-in">{label}</a>
  ),
  MemberOnly: ({
    children,
    fallback = null,
  }: {
    children: React.ReactNode;
    fallback?: React.ReactNode;
  }) => (mocks.member ? children : fallback),
  PkNavLink: ({
    href,
    memberHref,
    children,
    exact: _exact,
    matchQuery: _matchQuery,
    activeClassName: _active,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    memberHref?: string;
    exact?: boolean;
    matchQuery?: boolean;
    activeClassName?: string;
  }) => (
    <a href={mocks.member && memberHref ? memberHref : href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("./mobile-menu", () => ({
  MobileMenu: ({
    label,
    children,
  }: React.PropsWithChildren<{ label: string }>) => (
    <section aria-label={label}>{children}</section>
  ),
}));
vi.mock("./session-watcher", () => ({ SessionWatcher: () => null }));
vi.mock("@/server/prepkit/landing", () => ({
  publishedGuideHubs: mocks.guides,
}));
vi.mock("@/lib/prepkit/shell-telemetry", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/prepkit/shell-telemetry")
  >("@/lib/prepkit/shell-telemetry");
  return { ...actual, reportShellError: mocks.report };
});

import { legalSlugs } from "@/lib/prepkit/legal";

import { ShellErrorView } from "./boundaries";
import { BrandLink, BrandMark } from "./brand";
import { MemberShell } from "./member-shell";
import { ShellPageHeader } from "./page-header";
import { PublicFooter } from "./public-footer";
import { PublicHeader } from "./public-header";
import { SkipToContent } from "./skip-to-content";
import { SlimFooter } from "./slim-footer";

// Footer groups and the sidebar read the desktop breakpoint; jsdom has none.
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
})) as unknown as typeof window.matchMedia;

beforeEach(() => {
  mocks.member = false;
  vi.clearAllMocks();
  mocks.source = undefined;
  mocks.support = undefined;
  mocks.guides.mockResolvedValue([]);
});

describe("shell building blocks", () => {
  it("renders the brand, bypass link, and optional page-header content", () => {
    const { rerender } = render(
      <>
        <BrandMark className="mark" />
        <BrandLink locale="ar" label="Home" className="brand" />
        <SkipToContent label="Skip" />
        <ShellPageHeader
          title="Title"
          description="Detail"
          actions={<button type="button">Act</button>}
        />
      </>,
    );
    expect(document.querySelector("svg.mark")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    // The wordmark goes home, not to search (landing audit bug 8).
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      "/ar",
    );
    expect(screen.getByRole("link", { name: "Home" })).toHaveClass("min-w-11");
    // Prompt 70 P3-6: centred at the top with its own padding, so it does
    // not cover the logo at the inline start.
    expect(screen.getByRole("link", { name: "Skip" })).toHaveClass(
      "focus-visible:start-1/2",
      "focus-visible:top-[4.5rem]",
      "sm:focus-visible:top-2",
      "px-4",
      "py-2",
      "min-w-11",
    );
    expect(screen.getByRole("heading", { name: "Title" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Act" })).toBeVisible();
    rerender(<ShellPageHeader title="Bare" />);
    expect(screen.queryByText("Detail")).toBeNull();
  });

  it("reports a shell error once, hides raw detail, retries, and stays in-shell", async () => {
    const reset = vi.fn();
    const { rerender } = render(
      <ShellErrorView
        shell="member"
        digest="safe-digest"
        reset={reset}
        homeHref="/en/member"
        homeLabel="Account"
      />,
    );
    await waitFor(() =>
      expect(mocks.report).toHaveBeenCalledWith("member", "safe-digest"),
    );
    fireEvent.click(screen.getByRole("button", { name: /retry/ }));
    expect(reset).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute(
      "href",
      "/en/member",
    );
    expect(screen.queryByText("safe-digest")).toBeNull();
    rerender(
      <ShellErrorView
        shell="member"
        digest="changed"
        reset={reset}
        homeHref="/en/member"
        homeLabel="Account"
      />,
    );
    expect(mocks.report).toHaveBeenCalledOnce();
  });

  it("renders public header account entry by viewer state", async () => {
    const { rerender } = render(
      await PublicHeader({
        locale: "en",
        viewer: { status: "anonymous", expired: false },
      }),
    );
    const drawer = () =>
      screen.getByRole("region", { name: "prepkit.shell.nav.menu" });
    const outsideDrawer = () =>
      screen
        .getAllByRole("link", { name: /signIn/ })
        .filter((link) => !drawer().contains(link));
    expect(outsideDrawer()).toHaveLength(1);
    expect(outsideDrawer()[0]).toHaveAttribute("href", "/sign-in");
    // Desktop nav plus the drawer's Directory and Product groups.
    expect(screen.getAllByRole("navigation")).toHaveLength(3);
    mocks.member = true;
    rerender(
      await PublicHeader({
        locale: "ar",
        viewer: {
          status: "member",
          userId: "fixture",
          email: "",
          name: "",
        },
        searchDefault: "graph",
      }),
    );
    expect(
      screen
        .getAllByRole("link", { name: /account/ })
        .filter((link) => !drawer().contains(link))[0],
    ).toHaveAttribute("href", "/ar/member");
  });

  it.each(["en", "ar"] as const)(
    "groups the mobile drawer with account, language and theme (P2-14) in %s",
    async (locale) => {
      const { rerender } = render(
        await PublicHeader({
          locale,
          viewer: { status: "anonymous", expired: false },
        }),
      );
      let drawer = screen.getByRole("region", {
        name: "prepkit.shell.nav.menu",
      });
      for (const heading of [
        "prepkit.shell.nav.directory",
        "prepkit.shell.footer.product",
        "prepkit.shell.nav.account",
        "prepkit.shell.nav.languageHeading",
      ])
        expect(
          within(drawer).getByRole("heading", { name: heading }),
        ).toBeInTheDocument();
      expect(
        within(drawer).getByRole("navigation", {
          name: "prepkit.shell.nav.directory",
        }),
      ).toBeInTheDocument();
      expect(
        within(drawer).getByRole("link", { name: /signIn/ }),
      ).toBeInTheDocument();
      expect(
        within(drawer).getByRole("list", {
          name: "prepkit.shell.locale.label",
        }),
      ).toBeInTheDocument();
      expect(
        within(drawer).getByRole("group", {
          name: "prepkit.shell.nav.themeHeading",
        }),
      ).toBeInTheDocument();
      // Rows keep the 44px target.
      for (const link of within(drawer).getAllByRole("link"))
        if (link.closest("nav"))
          expect(link.className).toMatch(/\bmin-h-11\b|\bpk-drawer-link\b/);
      mocks.member = true;
      rerender(
        await PublicHeader({
          locale,
          viewer: {
            status: "member",
            userId: "fixture",
            email: "",
            name: "",
            preferredLocale: "fr",
          },
        }),
      );
      drawer = screen.getByRole("region", { name: "prepkit.shell.nav.menu" });
      expect(
        within(drawer).getByRole("link", { name: /nav\.account/ }),
      ).toHaveAttribute("href", `/${locale}/member`);
      expect(within(drawer).queryByRole("link", { name: /signIn/ })).toBeNull();
      // Prompt 70 P1-2: the public header no longer reads the viewer, so it
      // renders no profile-locale sync; the member shell does (P1-1).
      expect(document.querySelector("[data-locale-sync]")).toBeNull();
    },
  );

  it("lists the roadmap index in the Directory menu (prompt 61 P1.4)", async () => {
    render(
      await PublicHeader({
        locale: "ar",
        viewer: { status: "anonymous", expired: false },
      }),
    );
    const menu = screen.getByRole("region", {
      name: "prepkit.shell.nav.menu",
    });
    expect(
      within(menu).getByRole("link", { name: "prepkit.shell.nav.roadmaps" }),
    ).toHaveAttribute("href", "/ar/roadmaps");
  });

  it("lists the public indexes and sends members straight to practice (prompt 61 P4.1/P4.2)", async () => {
    const { rerender } = render(
      await PublicHeader({
        locale: "ar",
        viewer: { status: "anonymous", expired: false },
      }),
    );
    const menu = screen.getByRole("region", {
      name: "prepkit.shell.nav.menu",
    });
    for (const [name, href] of [
      ["questions", "/ar/questions"],
      ["companies", "/ar/companies"],
      ["companyPolicies", "/ar/companies/ai-policies"],
    ])
      expect(
        within(menu).getByRole("link", { name: `prepkit.shell.nav.${name}` }),
      ).toHaveAttribute("href", href);
    const practice = () =>
      screen
        .getAllByRole("link", { name: "prepkit.shell.nav.practice" })
        .map((link) => link.getAttribute("href"));
    expect(new Set(practice())).toEqual(new Set(["/ar#pk-landing-try"]));
    mocks.member = true;
    rerender(
      await PublicHeader({
        locale: "ar",
        viewer: {
          status: "member",
          userId: "fixture",
          email: "",
          name: "",
        },
      }),
    );
    expect(new Set(practice())).toEqual(new Set(["/ar/member/interviews"]));
  });

  it.each(["en", "ar"] as const)(
    "adds a Guides menu for published guide hubs only (content-depth, 2026-12-10) in %s",
    async (locale) => {
      mocks.guides.mockResolvedValue([
        { family: "best", pages: 4 },
        { family: "role", pages: 2 },
        { family: "company", pages: 3 },
      ]);
      render(
        await PublicHeader({
          locale,
          viewer: { status: "anonymous", expired: false },
        }),
      );
      // Desktop: a second disclosure trigger beside Directory.
      const desktop = screen
        .getAllByRole("navigation", { name: "prepkit.shell.nav.primaryLabel" })
        .at(0) as HTMLElement;
      const trigger = within(desktop).getByRole("button", {
        name: "prepkit.shell.nav.guides",
      });
      expect(trigger).toHaveAttribute("aria-haspopup", "menu");
      expect(trigger).toHaveClass("min-h-11");
      // Drawer: a Guides group with only the non-empty guide hubs, in menu
      // order. Companies stay in the Directory group.
      const drawer = screen.getByRole("region", {
        name: "prepkit.shell.nav.menu",
      });
      const guides = within(drawer).getByRole("navigation", {
        name: "prepkit.shell.nav.guides",
      });
      expect(
        within(guides)
          .getAllByRole("link")
          .map((link) => [link.textContent, link.getAttribute("href")]),
      ).toEqual([
        ["prepkit.directory.families.best", `/${locale}/best`],
        ["prepkit.directory.families.role", `/${locale}/roadmaps`],
      ]);
    },
  );

  it("hides the Guides menu when no guide hub is published or the read fails", async () => {
    const { rerender } = render(
      await PublicHeader({
        locale: "en",
        viewer: { status: "anonymous", expired: false },
      }),
    );
    expect(
      screen.queryByRole("button", { name: "prepkit.shell.nav.guides" }),
    ).toBeNull();
    expect(
      screen.queryByRole("navigation", { name: "prepkit.shell.nav.guides" }),
    ).toBeNull();
    mocks.guides.mockRejectedValue(new Error("database offline"));
    rerender(
      await PublicHeader({
        locale: "en",
        viewer: { status: "anonymous", expired: false },
      }),
    );
    expect(
      screen.queryByRole("button", { name: "prepkit.shell.nav.guides" }),
    ).toBeNull();
  });

  it("lets the search-first landing page suppress only the duplicate header search", async () => {
    render(
      await PublicHeader({
        locale: "en",
        viewer: { status: "anonymous", expired: false },
        showSearch: false,
      }),
    );
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /signIn/ })[0]).toBeVisible();
    expect(screen.getAllByRole("navigation")).toHaveLength(3);
  });

  it("renders the slim member/404 footer with legal links and AGPL, without a second language or theme control (P4.5, P1-2)", async () => {
    render(await SlimFooter({ locale: "ar" }));
    const footer = document.querySelector("[data-pk-slim-footer]");
    expect(footer).not.toBeNull();
    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    for (const href of [
      "/ar/legal/terms",
      "/ar/legal/privacy",
      "/ar/legal/cookies",
      "/ar/legal/do-not-sell",
      "/ar/legal",
      "https://www.gnu.org/licenses/agpl-3.0.html",
    ])
      expect(hrefs).toContain(href);
    // Legal placement matrix: every policy is linked, each exactly once.
    const policyHrefs = hrefs.filter((href) => href?.startsWith("/ar/legal/"));
    expect([...policyHrefs].sort()).toEqual(
      legalSlugs.map((slug) => `/ar/legal/${slug}`).sort(),
    );
    // P1-2: member pages and 404s keep language and theme in the header
    // (and Settings); the footer does not repeat them.
    expect(
      screen.queryByText("prepkit.shell.locale.label", { exact: false }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Theme" })).toBeNull();
    // No product, directory or newsletter columns.
    expect(document.querySelector("#pk-footer-product")).toBeNull();
  });

  it.each(["en", "ar"] as const)(
    "never ellipsizes footer navigation or the tagline (P2-7) in %s",
    async (locale) => {
      const { container } = render(await PublicFooter({ locale }));
      const tagline = screen.getByText("prepkit.shell.footer.tagline");
      expect(tagline.className).not.toMatch(/truncate|line-clamp/);
      const nav = container.querySelectorAll(
        "[data-legal-footer] a, [data-legal-footer] summary",
      );
      expect(nav.length).toBeGreaterThan(10);
      for (const link of nav) {
        expect(link.className).not.toMatch(/truncate|line-clamp|ellipsis/);
        // `.pk-footer-summary` carries min-h-11 (prompt 70 P1-1).
        expect(link.className).toMatch(
          /\bmin-h-11\b|\bpk-footer-link\b|\bpk-footer-summary\b/,
        );
      }
    },
  );

  it("renders footer conditionals and locale-scoped directory links", async () => {
    const { rerender } = render(await PublicFooter({ locale: "en" }));
    expect(screen.queryByRole("link", { name: /contactSupport/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /source\.label/ })).toBeNull();
    mocks.support = "support@example.test";
    mocks.source = "https://code.example/prepkit";
    rerender(await PublicFooter({ locale: "ar" }));
    expect(
      screen.getByRole("link", { name: /contactSupport/ }),
    ).toHaveAttribute("href", "mailto:support@example.test");
    expect(screen.getByRole("link", { name: /source\.label/ })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    // One footer: every policy is linked exactly once.
    const policyHrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href) => href?.startsWith("/ar/legal/"));
    expect(new Set(policyHrefs).size).toBe(policyHrefs.length);
    expect(policyHrefs).toContain("/ar/legal/do-not-sell");
    // Short columns: the rest sit behind "More", still one click away.
    expect(new Set(policyHrefs.map((href) => href?.split("#")[0]))).toEqual(
      new Set(legalSlugs.map((slug) => `/ar/legal/${slug}`)),
    );
    expect(
      screen.getByRole("link", { name: /legal\.ui\.allPolicies/ }),
    ).toHaveAttribute("href", "/ar/legal");
    expect(document.querySelectorAll("[data-legal-footer]")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /agplLicense/ })).toHaveAttribute(
      "rel",
      expect.stringContaining("license"),
    );
    // Prompt 70 P1-2: footer rows carry `.pk-footer-link`/`.pk-bar-link`,
    // whose rules (checked below) hold the 44px minimum.
    for (const link of screen.getAllByRole("link"))
      expect(link.className).toMatch(
        /\bmin-w-11\b|\bpk-footer-link\b|\bpk-bar-link\b/,
      );
  });

  it("renders member navigation", async () => {
    render(
      await MemberShell({
        locale: "en",
        email: "member@example.test",
        children: <p>Member content</p>,
      }),
    );
    expect(screen.getByRole("main")).toHaveTextContent("Member content");
    expect(
      screen.getByRole("button", { name: /collapseSidebar/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("member@example.test")).toHaveAttribute(
      "dir",
      "ltr",
    );
    const dashboards = screen.getAllByRole("link", {
      name: /member\.dashboard/,
    });
    expect(dashboards.length).toBeGreaterThan(0);
    for (const link of dashboards)
      expect(link).toHaveAttribute("href", "/en/member");
    expect(screen.getByRole("navigation", { name: /tabsLabel/ })).toBeVisible();
  });
});

describe("shell link classes keep their targets (prompt 70 P1-2)", () => {
  it("defines each class with a 44px row and no truncation", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("src/styles/globals.css", "utf8");
    for (const name of [
      "pk-footer-link",
      "pk-bar-link",
      "pk-nav-link",
      "pk-drawer-link",
    ]) {
      const rule = new RegExp(`\\.${name}\\s*\\{\\s*@apply ([^;]+);`).exec(
        css,
      )?.[1];
      expect(rule, name).toContain("min-h-11");
      expect(rule, name).not.toMatch(/truncate|line-clamp|ellipsis/);
    }
  });
});
