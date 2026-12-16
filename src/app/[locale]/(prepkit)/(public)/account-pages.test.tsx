import { cleanup, render, screen } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  viewer: { status: "anonymous", expired: false } as
    | { status: "anonymous"; expired: boolean }
    | {
        status: "member";
        userId: string;
        email: string;
        name: string;
        role: "user" | "moderator" | "admin";
      },
  tokenState: "valid" as "valid" | "expired" | "missing" | "unavailable",
  setLocale: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: mocks.setLocale,
  getTranslations: async ({ namespace }: { namespace: string }) =>
    Object.assign((key: string) => `${namespace}.${key}`, {
      rich: (
        key: string,
        tags: Record<string, (chunks: React.ReactNode) => React.ReactNode>,
      ) => (
        <>
          {`${namespace}.${key}`}
          {Object.entries(tags).map(([tag, render]) => (
            <span key={tag}>{render(tag)}</span>
          ))}
        </>
      ),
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
}));
vi.mock("@/server/prepkit/magic-link-state", () => ({
  readMagicLinkTokenState: async () => mocks.tokenState,
}));
vi.mock("@/components/prepkit/account/account-messages", () => ({
  AccountMessages: ({ children }: React.PropsWithChildren) => (
    <div data-account-messages="">{children}</div>
  ),
}));
vi.mock("@/components/prepkit/account/account-frame", () => ({
  AccountFrame: ({
    title,
    intro,
    children,
  }: React.PropsWithChildren<{ title: string; intro?: React.ReactNode }>) => (
    <main>
      <h1>{title}</h1>
      {intro}
      {children}
    </main>
  ),
}));
vi.mock("@/components/prepkit/account/local-work-summary", () => ({
  LocalWorkSummary: () => <p>local-work</p>,
}));
vi.mock("@/components/prepkit/account/sign-in-form", () => ({
  SignInForm: ({ locale, next }: { locale: string; next: string | null }) => (
    <form aria-label="sign-in">
      {locale}:{next ?? "none"}
    </form>
  ),
}));
vi.mock("@/components/prepkit/account/sent-panel", () => ({
  SentPanel: ({ locale, next }: { locale: string; next: string | null }) => (
    <section aria-label="sent">
      {locale}:{next ?? "none"}
    </section>
  ),
}));
vi.mock("@/components/prepkit/account/sign-out-panel", () => ({
  SignOutPanel: ({ locale }: { locale: string }) => (
    <button type="button">sign-out:{locale}</button>
  ),
}));
vi.mock("@/components/prepkit/account/verify-leaves", () => ({
  ContinueSignInLink: ({ href, auto }: { href: string; auto?: boolean }) => (
    <a href={href} data-auto={String(Boolean(auto))}>
      consume-link
    </a>
  ),
  UsedLinkHint: ({ token }: { token: string | null }) => (
    <p>used:{token ?? "none"}</p>
  ),
}));
vi.mock("@/components/prepkit/state-panel", () => ({
  StatePanel: ({
    kind,
    title,
    primaryAction,
    secondaryAction,
    children,
  }: React.PropsWithChildren<{
    kind: string;
    title: string;
    primaryAction?: React.ReactNode;
    secondaryAction?: React.ReactNode;
  }>) => (
    <section data-kind={kind}>
      <h2>{title}</h2>
      {primaryAction}
      {secondaryAction}
      {children}
    </section>
  ),
}));

import { siteConfig } from "@/lib/seo/site";
import SessionExpiredPage, {
  generateMetadata as expiredMetadata,
} from "./session-expired/page";
import { GET as completeSignIn } from "./sign-in/complete/route";
import SignInPage, { generateMetadata as signInMetadata } from "./sign-in/page";
import SignInSentPage, {
  generateMetadata as sentMetadata,
} from "./sign-in/sent/page";
import VerifyPage, {
  generateMetadata as verifyMetadata,
} from "./sign-in/verify/page";
import SignOutPage, {
  generateMetadata as signOutMetadata,
} from "./sign-out/page";

const params = Promise.resolve({ locale: "ar" });
const props = (query: Record<string, string | string[] | undefined> = {}) => ({
  params,
  searchParams: Promise.resolve(query),
});
const member = (role: "user" | "moderator" | "admin" = "user") => ({
  status: "member" as const,
  userId: "fixture",
  email: "member@example.test",
  name: "Fixture",
  role,
});
const token = "abcdefghijklmnopqrstuvwxyzABCDEF";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer = { status: "anonymous", expired: false };
  mocks.tokenState = "valid";
});

describe("account route metadata", () => {
  it("marks utility and private account families correctly", async () => {
    expect((await signInMetadata(props())).robots).toMatchObject({
      index: false,
      follow: true,
    });
    expect((await sentMetadata(props())).robots).toMatchObject({
      index: false,
      follow: true,
    });
    for (const build of [expiredMetadata, verifyMetadata, signOutMetadata]) {
      expect((await build(props())).robots).toMatchObject({
        index: false,
        follow: false,
      });
    }
    expect((await verifyMetadata(props())).referrer).toBe("no-referrer");
  });
});

describe("account pages", () => {
  it("renders anonymous sign-in with validated reason and next", async () => {
    const { unmount } = render(
      await SignInPage(props({ reason: "expired", next: "/ar/search?q=x" })),
    );
    expect(screen.getByText(/reason.expired/)).toBeVisible();
    expect(screen.getByRole("form", { name: "sign-in" })).toHaveTextContent(
      "/ar/search?q=x",
    );
    unmount();
    render(
      await SignInPage(
        props({ reason: ["expired"], next: "https://evil.invalid" }),
      ),
    );
    expect(screen.queryByText(/reason.expired/)).toBeNull();
  });

  it("names account creation when 'Create an account' opens it (prompt 64 P1-6)", async () => {
    render(await SignInPage(props({ create: "1" })));
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "prepkit.account.signIn.createTitle",
      }),
    ).toBeVisible();
    expect(
      screen.getByText("prepkit.account.signIn.createIntro"),
    ).toBeVisible();
    cleanup();
    const { container } = render(await SignInPage(props({})));
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "prepkit.account.signIn.title",
      }),
    ).toBeVisible();
    // Prompt 70 N-6.1: the signed-out card gets the account client copy.
    expect(
      container.querySelector("[data-account-messages] h1"),
    ).not.toBeNull();
  });

  it("keeps sign-in free of the late-hydrating local-work box (no CLS)", async () => {
    render(await SignInPage(props({})));
    expect(screen.queryByText("local-work")).toBeNull();
    expect(document.querySelector("[data-sign-in-intent]")).toBeNull();
  });

  it("renders one heading, inline legal links and three short benefits", async () => {
    render(await SignInPage(props({})));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "terms" })).toHaveAttribute(
      "href",
      "/ar/legal/terms",
    );
    expect(screen.getByRole("link", { name: "privacy" })).toHaveAttribute(
      "href",
      "/ar/legal/privacy",
    );
    expect(
      screen
        .getAllByRole("listitem")
        .map((item) => item.textContent?.replace(/^.*benefits\./, "")),
    ).toEqual(["save", "track", "practice"]);
  });

  it.each([
    ["/ar/member/interviews?mode=behavioral", "practice", /practiceMode/],
    [
      "/ar/member/interviews?mode=behavioral&draft=1",
      "practice",
      /practiceDraft/,
    ],
    ["/ar/member/saved", "save", /intent\.save/],
  ] as const)(
    "names the interrupted action for %s",
    async (next, kind, copy) => {
      render(await SignInPage(props({ next })));
      const note = document.querySelector(`[data-sign-in-intent="${kind}"]`);
      expect(note).not.toBeNull();
      expect(screen.getByText(copy)).toBeVisible();
    },
  );

  it.each(["user", "moderator", "admin"] as const)(
    "redirects an already signed-in %s safely",
    async (role) => {
      mocks.viewer = member(role);
      render(await SignInPage(props({ next: "/ar/member/saved" })));
      expect(screen.getByRole("link", { name: /continue/ })).toHaveAttribute(
        "href",
        "/ar/member/saved",
      );
      expect(
        screen.getByRole("link", { name: /useAnotherAccount/ }),
      ).toHaveAttribute("href", "/ar/sign-out");
    },
  );

  it("renders sent without enumerating and drops unsafe next", async () => {
    render(await SignInSentPage(props({ next: "//evil.invalid" })));
    expect(screen.getByLabelText("sent")).toHaveTextContent("ar:none");
  });

  it("recovers an anonymous expired session with only a safe browse path", async () => {
    const { unmount } = render(
      await SessionExpiredPage(props({ next: "/ar/search?q=x" })),
    );
    expect(screen.getByRole("link", { name: /keepBrowsing/ })).toHaveAttribute(
      "href",
      "/ar/search?q=x",
    );
    unmount();
    render(await SessionExpiredPage(props({ next: "/ar/member/settings" })));
    expect(screen.getByRole("link", { name: /keepBrowsing/ })).toHaveAttribute(
      "href",
      "/ar/search",
    );
  });

  it("continues a restored staff session to its destination", async () => {
    mocks.viewer = member("moderator");
    render(await SessionExpiredPage(props({ next: "/ar/member/support" })));
    expect(screen.getByRole("link", { name: /continue/ })).toHaveAttribute(
      "href",
      "/ar/member/support",
    );
  });

  it.each([
    ["valid", {}, "consume-link", "consume"],
    ["expired", {}, "expiredTitle", "expired"],
    ["missing", {}, "invalidTitle", "error"],
    ["unavailable", {}, "unavailableTitle", "error"],
    ["valid", { state: "failed" }, "invalidTitle", "error"],
  ] as const)(
    "renders verify state %s %#",
    async (state, extra, text, kind) => {
      mocks.tokenState = state;
      render(await VerifyPage(props({ token, ...extra })));
      expect(screen.getByText(new RegExp(text))).toBeVisible();
      if (kind !== "consume")
        expect(
          screen
            .getByText(new RegExp(text))
            .closest("main")
            ?.querySelector(`[data-kind=${kind}]`),
        ).toBeTruthy();
    },
  );

  it("renders invalid malformed and array tokens with local used hints", async () => {
    const { unmount } = render(await VerifyPage(props({ token: "bad" })));
    expect(screen.getByText("used:none")).toBeVisible();
    unmount();
    render(await VerifyPage(props({ token: [token] })));
    expect(screen.getByText("used:none")).toBeVisible();
  });

  it("shows already-used recovery for a signed-in member", async () => {
    mocks.viewer = member("admin");
    mocks.tokenState = "missing";
    render(await VerifyPage(props({ token, next: "/ar/member/saved" })));
    expect(screen.getByRole("link", { name: /goOn/ })).toHaveAttribute(
      "href",
      "/ar/member/saved",
    );
  });

  it("renders verify-unavailable retry only with a valid token", async () => {
    mocks.tokenState = "unavailable";
    render(await VerifyPage(props({ token, next: "/ar/search" })));
    expect(screen.getByRole("link", { name: /retry/ })).toHaveAttribute(
      "href",
      expect.stringContaining("token="),
    );
  });

  it("renders signed-out, anonymous, and member sign-out screens", async () => {
    const { unmount } = render(await SignOutPage(props({ done: "1" })));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /doneTitle/,
    );
    unmount();
    render(await SignOutPage(props({ done: "0" })));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /notSignedInTitle/,
    );
    unmount();
    mocks.viewer = member();
    render(await SignOutPage(props()));
    expect(screen.getByRole("button", { name: "sign-out:ar" })).toBeVisible();
  });

  it.each(["anonymous", "user", "moderator", "admin"] as const)(
    "completes sign-in for %s with a real 307",
    async (kind) => {
      mocks.viewer =
        kind === "anonymous"
          ? { status: "anonymous", expired: false }
          : member(kind);
      const response = await completeSignIn(
        new Request(
          `https://app.example/ar/sign-in/complete?next=${encodeURIComponent("/ar/member/saved")}`,
        ),
        { params },
      );
      expect(response.status).toBe(307);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("location")).toContain(
        kind === "anonymous" ? "/ar/sign-in/verify" : "/ar/member/saved",
      );
      expect(new URL(response.headers.get("location") ?? "").hash).toBe("");
    },
  );

  it("redirects to the public origin, not the container bind address", async () => {
    for (const viewer of [
      member("user"),
      { status: "anonymous" as const, expired: false },
    ]) {
      mocks.viewer = viewer;
      const response = await completeSignIn(
        new Request("https://0.0.0.0:3000/en/sign-in/complete?next=%2Fen"),
        { params: Promise.resolve({ locale: "en" }) },
      );
      const location = new URL(response.headers.get("location") ?? "");
      expect(location.origin).toBe(new URL(siteConfig.url).origin);
    }
  });

  it.each([
    ["signs a signed-out visitor in without a click", false],
    ["asks before replacing an existing session", true],
  ] as const)("%s", async (_name, signedIn) => {
    mocks.viewer = signedIn
      ? member()
      : { status: "anonymous", expired: false };
    mocks.tokenState = "valid";
    render(await VerifyPage(props({ token: "a".repeat(32) })));
    expect(screen.getByRole("link", { name: "consume-link" })).toHaveAttribute(
      "data-auto",
      String(!signedIn),
    );
    expect(screen.queryByText(/consumeNote/) !== null).toBe(signedIn);
  });

  // Every role lands on the member overview unless a destination is given.
  it.each([
    ["admin", "en", null, "/en/member"],
    ["admin", "ar", "/ar/member/saved", "/ar/member/saved"],
    ["user", "en", null, "/en/member"],
    [
      "user",
      "ar",
      "/ar/member/interviews?mode=genai",
      "/ar/member/interviews?mode=genai",
    ],
    ["moderator", "en", null, "/en/member"],
    ["moderator", "en", "//evil.invalid", "/en/member"],
  ] as const)(
    "lands %s in %s with next=%s on %s",
    async (kind, locale, next, expected) => {
      mocks.viewer = member(kind);
      const query = next ? `?next=${encodeURIComponent(next)}` : "";
      const response = await completeSignIn(
        new Request(`https://app.example/${locale}/sign-in/complete${query}`),
        { params: Promise.resolve({ locale }) },
      );
      expect(response.status).toBe(307);
      const location = new URL(response.headers.get("location") ?? "");
      expect(`${location.pathname}${location.search}`).toBe(expected);
    },
  );
});
