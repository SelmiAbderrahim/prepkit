import { render, screen } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  viewer: {
    status: "member",
    userId: "fixture",
    email: "member@example.test",
    name: "Fixture",
  } as
    | { status: "anonymous"; expired: boolean }
    | {
        status: "member";
        userId: string;
        email: string;
        name: string;
      },
  support: undefined as string | undefined,
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
  redirect: vi.fn((href: string) => {
    throw new Error(`redirect:${href}`);
  }),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getMessages: async () => ({ prepkit: { registries: {} } }),
  getNow: async () => new Date("2026-01-01T00:00:00.000Z"),
  getTimeZone: async () => "UTC",
  getTranslations: async ({ namespace }: { namespace: string }) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) =>
        `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
      // Rich messages render their key; tag callbacks are not invoked.
      { rich: (key: string) => `${namespace}.${key}` },
    ),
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
vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: async () => mocks.viewer,
}));
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({}),
}));
vi.mock("@/lib/env", () => ({
  env: {
    get PREPKIT_SUPPORT_EMAIL() {
      return mocks.support;
    },
  },
}));
vi.mock("@/components/prepkit/shell/theme-toggle", () => ({
  PkThemeToggle: () => <button type="button">theme</button>,
  PublicThemeToggle: () => <button type="button">theme</button>,
  PkThemeRadios: ({ legend }: { legend: string }) => (
    <fieldset>
      <legend>{legend}</legend>
    </fieldset>
  ),
}));
vi.mock("@/components/prepkit/shell/client-leaves", () => ({
  PkLocaleMenu: ({ locale }: { locale: string }) => (
    <button type="button">locale:{locale}</button>
  ),
}));
vi.mock("@/components/prepkit/shell/page-header", () => ({
  ShellPageHeader: ({
    title,
    description,
  }: { title: string; description?: string }) => (
    <header>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </header>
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
      <h2>{title}</h2>
      {primaryAction}
      {secondaryAction}
    </section>
  ),
}));
vi.mock("@/components/prepkit/member/privacy-actions", () => ({
  ExportDataButton: ({ labels }: { labels: { action: string } }) => (
    <button type="button">{labels.action}</button>
  ),
  DeleteAccountDialog: ({ labels }: { labels: { trigger: string } }) => (
    <button type="button">{labels.trigger}</button>
  ),
}));
// Prompt 71 P7.4: the "Guide me" client leaves on the overview and in Settings.
vi.mock("@/components/prepkit/guide/guide-overview-link", () => ({
  GuideOverviewLink: ({ href, label }: { href: string; label: string }) => (
    <a href={href}>{label}</a>
  ),
}));
vi.mock("@/components/prepkit/guide/guide-launcher-preference", () => ({
  GuideLauncherPreference: ({
    initial,
    labels,
  }: {
    initial: boolean;
    labels: { label: string };
  }) => (
    <label>
      <input type="checkbox" defaultChecked={initial} />
      {labels.label}
    </label>
  ),
}));

import MemberSectionPage, {
  generateMetadata as memberSectionMetadata,
} from "./member/[section]/page";
import MemberDashboardPage, {
  generateMetadata as memberMetadata,
} from "./member/page";

const member = (name = "Fixture") => ({
  status: "member" as const,
  userId: "fixture",
  email: "member@example.test",
  name,
});
const base = (locale = "ar") => ({ params: Promise.resolve({ locale }) });
const section = (value: string, locale = "ar") => ({
  params: Promise.resolve({ locale, section: value }),
});

async function resolveServerNode(
  node: React.ReactNode,
): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveServerNode));
  if (!React.isValidElement(node)) return node;
  if (typeof node.type === "function") {
    const component = node.type as (
      props: unknown,
    ) => React.ReactNode | Promise<React.ReactNode>;
    return resolveServerNode(await component(node.props));
  }
  const props = node.props as { children?: React.ReactNode };
  return React.cloneElement(node, {}, await resolveServerNode(props.children));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer = member();
  mocks.support = undefined;
});

describe("member pages", () => {
  it("builds private dashboard metadata and returns null when fail-closed", async () => {
    expect((await memberMetadata(base())).robots).toMatchObject({
      index: false,
      follow: false,
    });
    mocks.viewer = { status: "anonymous", expired: false };
    expect(await MemberDashboardPage(base())).toBeNull();
  });

  it("renders the named and unnamed dashboard with its shortcuts", async () => {
    mocks.viewer = member("  ");
    const { unmount } = render(
      await resolveServerNode(await MemberDashboardPage(base())),
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "dashboard.title",
    );
    expect(
      screen.getByRole("link", { name: "prepkit.guide.overview.link" }),
    ).toHaveAttribute("href", "/ar/help");
    unmount();
    mocks.viewer = member(" Named ");
    render(await resolveServerNode(await MemberDashboardPage(base("en"))));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "titleNamed",
    );
  });

  it("conceals metadata for unknown member sections and builds known metadata", async () => {
    expect(
      (await memberSectionMetadata(section("unknown"))).robots,
    ).toMatchObject({ index: false, follow: false });
    expect(
      (await memberSectionMetadata(section("settings"))).alternates?.canonical,
    ).toContain("/ar/member/settings");
  });

  it("not-founds unknown sections and returns null without a member", async () => {
    await expect(MemberSectionPage(section("unknown"))).rejects.toThrow(
      "not-found",
    );
    mocks.viewer = { status: "anonymous", expired: false };
    expect(await MemberSectionPage(section("settings"))).toBeNull();
  });

  it.each(["saved", "progress"] as const)(
    "renders a reload state when section %s cannot be read",
    async (value) => {
      render(await resolveServerNode(await MemberSectionPage(section(value))));
      expect(screen.getByText(/errorTitle/).closest("section")).toHaveAttribute(
        "data-kind",
        "error",
      );
      expect(screen.getAllByRole("link")).toHaveLength(1);
    },
  );

  it("links the interviews section to the practice route", async () => {
    render(
      await resolveServerNode(await MemberSectionPage(section("interviews"))),
    );
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/ar/member/interviews",
    );
  });

  it("renders the privacy export and deletion actions", async () => {
    render(
      await resolveServerNode(await MemberSectionPage(section("privacy"))),
    );
    expect(screen.getByRole("button", { name: /exportAction/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /deleteAction/ })).toBeVisible();
  });

  it("renders settings with LTR email and theme", async () => {
    render(
      await resolveServerNode(await MemberSectionPage(section("settings"))),
    );
    expect(screen.getByText("member@example.test")).toHaveAttribute(
      "dir",
      "ltr",
    );
    // P1-2: Settings offers the three theme choices as a radio group.
    expect(
      screen.getByRole("group", { name: /themeHint/ }),
    ).toBeInTheDocument();
    // Prompt 71 P7.4: the launcher switch, on when the read fails.
    expect(
      screen.getByRole("checkbox", { name: "prepkit.guide.preference.label" }),
    ).toBeChecked();
  });

  it("renders support unavailable and configured states", async () => {
    const { unmount } = render(
      await resolveServerNode(await MemberSectionPage(section("support"))),
    );
    expect(
      screen.getByText(/noContactTitle/).closest("section"),
    ).toHaveAttribute("data-kind", "unavailable");
    unmount();
    mocks.support = "support@example.test";
    render(
      await resolveServerNode(await MemberSectionPage(section("support"))),
    );
    expect(screen.getByRole("link", { name: /emailUs/ })).toHaveAttribute(
      "href",
      "mailto:support@example.test",
    );
  });
});
