import { render, screen, within } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sidebarCookie: undefined as string | undefined,
  viewer: { status: "anonymous", expired: false } as
    | { status: "anonymous"; expired: boolean }
    | {
        status: "member";
        userId: string;
        email: string;
        name: string;
      },
  path: "/ar/member/settings?q=1" as string | null,
  paramsLocale: "ar" as string | undefined,
  redirect: vi.fn((href: string) => {
    throw new Error(`redirect:${href}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "ar",
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getLocale: async () => "ar",
  getTranslations: async (arg: string | { namespace: string }) => {
    const namespace = typeof arg === "string" ? arg : arg.namespace;
    return (key: string) => `${namespace}.${key}`;
  },
}));
vi.mock("next/navigation", () => ({
  useParams: () => ({ locale: mocks.paramsLocale }),
  usePathname: () => "/en",
  useSearchParams: () => new URLSearchParams(),
  redirect: mocks.redirect,
  notFound: mocks.notFound,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "pk-sidebar-collapsed" && mocks.sidebarCookie !== undefined
        ? { name, value: mocks.sidebarCookie }
        : undefined,
  }),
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
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: async () => mocks.viewer,
  currentRequestPath: async () => mocks.path,
}));
vi.mock("@/components/prepkit/shell/public-header", () => ({
  PublicHeader: ({ locale }: { locale: string }) => (
    <header>public:{locale}</header>
  ),
}));
vi.mock("@/components/prepkit/shell/slim-footer", () => ({
  SlimFooter: async ({ locale }: { locale: string }) => (
    <footer data-pk-slim-footer>slim:{locale}</footer>
  ),
}));
vi.mock("@/components/prepkit/shell/public-footer", () => ({
  PublicFooter: ({ locale }: { locale: string }) => (
    <footer>footer:{locale}</footer>
  ),
}));
vi.mock("@/components/prepkit/shell/member-shell", () => ({
  MemberShell: ({
    sidebarCollapsed,
    children,
  }: React.PropsWithChildren<{ sidebarCollapsed?: boolean }>) => (
    <section
      aria-label="member-shell"
      data-sidebar-collapsed={String(sidebarCollapsed)}
    >
      {children}
    </section>
  ),
}));
// Prompt 71 P7.4: the "Guide me" client leaves the layouts mount.
vi.mock("@/components/prepkit/guide/guide-mount", () => ({
  GuideMount: ({ userId, label }: { userId: string; label: string }) => (
    <div data-guide-mount={userId}>{label}</div>
  ),
}));
vi.mock("@/components/prepkit/guide/guide-palette-group", () => ({
  GuidePaletteGroup: () => null,
}));
vi.mock("@/components/prepkit/guide/guide-resume", () => ({
  GuideResume: () => null,
}));
vi.mock("@/components/prepkit/shell/boundaries", () => ({
  ShellErrorView: ({
    shell,
    digest,
    homeHref,
  }: { shell: string; digest?: string; homeHref: string }) => (
    <section aria-label="shell-error">
      {shell}:{digest}:{homeHref}
    </section>
  ),
}));
vi.mock("@/components/prepkit/skeleton", () => ({
  LoadingRegion: ({
    label,
    className,
  }: { label: string; className?: string }) => (
    <div role="status" className={className}>
      {label}
    </div>
  ),
}));
vi.mock("@/components/prepkit/state-panel", () => ({
  StatePanel: ({
    kind,
    title,
    primaryAction,
    secondaryAction,
  }: {
    kind: string;
    title: string;
    primaryAction?: React.ReactNode;
    secondaryAction?: React.ReactNode;
  }) => (
    <section data-kind={kind}>
      <h1>{title}</h1>
      {primaryAction}
      {secondaryAction}
    </section>
  ),
}));

import PublicError from "./(public)/error";
import PublicLayout from "./(public)/layout";
import PublicNotFound from "./(public)/not-found";
import MemberUnknownPage, {
  generateMetadata as memberUnknownMetadata,
} from "./member/[section]/[...rest]/page";
import MemberError from "./member/error";
import MemberLayout from "./member/layout";
import MemberLoading from "./member/loading";
import MemberNotFound from "./member/not-found";

const params = Promise.resolve({ locale: "ar" });
const member = () => ({
  status: "member" as const,
  userId: "fixture",
  email: "member@example.test",
  name: "Fixture",
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer = { status: "anonymous", expired: false };
  mocks.path = "/ar/member/settings?q=1";
  mocks.paramsLocale = "ar";
});

describe("shell layouts", () => {
  it("renders the public shell for anonymous and member viewers", async () => {
    const { unmount } = render(
      await PublicLayout({ params, children: <p>Page</p> }),
    );
    expect(screen.getByText("public:ar")).toBeVisible();
    expect(screen.getByText("footer:ar")).toBeVisible();
    unmount();
    mocks.viewer = member();
    render(await PublicLayout({ params, children: <p>Member page</p> }));
    expect(screen.getByText("Member page")).toBeVisible();
  });

  it.each([false, true])(
    "redirects anonymous member shell with expired=%s",
    async (expired) => {
      mocks.viewer = { status: "anonymous", expired };
      await expect(MemberLayout({ params, children: <p /> })).rejects.toThrow(
        expired ? "/ar/session-expired" : "/ar/sign-in",
      );
    },
  );

  it("drops an unsafe missing request path during member redirect", async () => {
    mocks.path = null;
    await expect(MemberLayout({ params, children: <p /> })).rejects.toThrow(
      "redirect:/ar/sign-in",
    );
  });

  it("renders the member shell with the guide", async () => {
    mocks.viewer = member();
    render(await MemberLayout({ params, children: <p>Protected</p> }));
    expect(screen.getByLabelText("member-shell")).toHaveTextContent(
      "Protected",
    );
    expect(document.querySelector("[data-guide-mount]")).toHaveAttribute(
      "data-guide-mount",
      "fixture",
    );
  });

  it.each([
    // No cookie yet: the slim icon rail is the default.
    [undefined, "true"],
    ["0", "false"],
    ["1", "true"],
  ] as const)(
    "renders the member sidebar width from cookie %s on the server",
    async (cookie, collapsed) => {
      mocks.viewer = member();
      mocks.sidebarCookie = cookie;
      render(await MemberLayout({ params, children: <p /> }));
      expect(screen.getByLabelText("member-shell")).toHaveAttribute(
        "data-sidebar-collapsed",
        collapsed,
      );
      mocks.sidebarCookie = undefined;
    },
  );
});

describe("loading, not-found, and error boundaries", () => {
  it("renders the member loading region", async () => {
    // Public pages have no segment fallback (one <main>, metadata in the
    // head); the member shell keeps its own.
    render(await MemberLoading());
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    expect(screen.getByRole("status")).toHaveClass(
      "min-h-[90rem]",
      "min-w-0",
      "sm:min-h-[58rem]",
    );
  });

  it("renders each not-found with its own safe home", async () => {
    for (const [view, hrefs] of [
      [PublicNotFound, ["/ar/search"]],
      // Prompt 61 P4.5: Overview, Search and Practice.
      [MemberNotFound, ["/ar/member", "/ar/search", "/ar/member/interviews"]],
    ] as const) {
      const { unmount } = render(await view());
      expect(
        within(screen.queryByRole("main") ?? document.body)
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")),
      ).toEqual(hrefs);
      unmount();
    }
    // The public 404 brings the slim footer (prompt 70: rendered by the
    // client leaf itself) and marks itself so the layout hides the full one.
    const { container } = render(await PublicNotFound());
    const slim = container.querySelector("[data-pk-slim-footer]");
    expect(slim).not.toBeNull();
    expect(
      within(slim as HTMLElement)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/ar/legal/terms",
      "/ar/legal/privacy",
      "/ar/legal/cookies",
      "/ar/legal/do-not-sell",
      "/ar/legal/legal-notice",
      "/ar/legal",
    ]);
    expect(container.querySelector("[data-pk-not-found]")).not.toBeNull();
  });

  it("sends unknown nested member URLs to the member not-found", async () => {
    await expect(
      MemberUnknownPage({ params: Promise.resolve({ locale: "ar" }) }),
    ).rejects.toThrow("not-found");
    expect(
      await memberUnknownMetadata({
        params: Promise.resolve({ locale: "ar" }),
      }),
    ).toMatchObject({ robots: { index: false } });
  });

  it("scopes all client error boundaries to their shell home", () => {
    const reset = vi.fn();
    for (const [View, shell, href] of [
      [PublicError, "public", "/ar/search"],
      [MemberError, "member", "/ar/member"],
    ] as const) {
      const { unmount } = render(
        <View
          error={Object.assign(new Error("private"), { digest: "digest-1" })}
          reset={reset}
        />,
      );
      expect(screen.getByLabelText("shell-error")).toHaveTextContent(
        `${shell}:digest-1:${href}`,
      );
      unmount();
    }
    mocks.paramsLocale = undefined;
    render(<PublicError error={new Error("private")} reset={reset} />);
    expect(screen.getByLabelText("shell-error")).toHaveTextContent(
      "public::/en/search",
    );
  });
});
