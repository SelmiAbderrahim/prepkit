import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  magicLink: vi.fn(),
  signOut: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  kinds: [] as string[],
  email: null as string | null,
  remaining: 0,
  total: 0,
  start: vi.fn(),
  save: vi.fn(),
  clear: vi.fn(),
  remember: vi.fn(),
  clearSession: vi.fn(),
  mark: vi.fn(),
  wasConsumed: false,
}));

// Prompt 70 P1-2: the frame's account catalog provider is a server
// component; these client renders only need its children.
vi.mock("./account-messages", () => ({
  AccountMessages: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`;
    t.rich = (key: string, values: Record<string, () => React.ReactNode>) => (
      <>
        {namespace}.{key} {values.email?.()}
      </>
    );
    return t;
  },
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
  useRouter: () => ({
    push: mocks.push,
    replace: mocks.replace,
    refresh: mocks.refresh,
  }),
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: { magicLink: mocks.magicLink },
    signOut: mocks.signOut,
  },
}));
vi.mock("@/lib/prepkit/anonymous-state", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/prepkit/anonymous-state")
  >("@/lib/prepkit/anonymous-state");
  return {
    ...actual,
    listAnonymousState: () => mocks.kinds,
    readSignInEmail: () => mocks.email,
    saveAnonymousState: mocks.save,
    clearAnonymousState: mocks.clear,
    rememberSignInEmail: mocks.remember,
    clearSessionScopedState: mocks.clearSession,
    markLinkConsumed: mocks.mark,
    wasLinkConsumed: () => mocks.wasConsumed,
  };
});
vi.mock("./use-countdown", () => ({
  useCountdown: () => ({
    remaining: mocks.remaining,
    total: mocks.total,
    start: mocks.start,
  }),
}));

import { AccountFrame } from "./account-frame";
import { LocalWorkSummary } from "./local-work-summary";
import { RateLimitNotice } from "./rate-limit-notice";
import { RememberSearch } from "./remember-search";
import { SentPanel } from "./sent-panel";
import { SignInCard } from "./sign-in-card";
import { SignInForm } from "./sign-in-form";
import { SignOutPanel } from "./sign-out-panel";
import { ContinueSignInLink, UsedLinkHint } from "./verify-leaves";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.kinds = [];
  mocks.email = null;
  mocks.remaining = 0;
  mocks.total = 0;
  mocks.wasConsumed = false;
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
});

describe("account access components", () => {
  it("renders the account frame with and without an introduction", () => {
    const { rerender } = render(
      <AccountFrame title="Access" intro={<p>Intro</p>}>
        <span>Body</span>
      </AccountFrame>,
    );
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("heading", { name: "Access" })).toBeVisible();
    rerender(
      <AccountFrame title="Access">
        <span>Body</span>
      </AccountFrame>,
    );
    expect(screen.queryByText("Intro")).toBeNull();
  });

  it("announces retained anonymous work only when present", async () => {
    const { unmount } = render(<LocalWorkSummary />);
    expect(screen.queryByRole("list")).toBeNull();
    unmount();
    mocks.kinds = ["searchFilters", "interviewDraft"];
    render(<LocalWorkSummary />);
    await waitFor(() =>
      expect(screen.getAllByRole("listitem")).toHaveLength(2),
    );
  });

  it("renders a stable rate-limit announcement and hidden ticking value", () => {
    const { rerender } = render(
      <RateLimitNotice remaining={4} waitSeconds={12} />,
    );
    expect(screen.getByText(/body/)).toHaveTextContent("12");
    expect(screen.getByText(/countdown/)).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    rerender(<RateLimitNotice remaining={0} waitSeconds={12} />);
    expect(screen.queryByText(/countdown/)).toBeNull();
  });

  it("saves and clears the current search", () => {
    const { rerender } = render(<RememberSearch href="/ar/search?q=x" />);
    expect(mocks.save).toHaveBeenCalledWith("searchFilters", {
      href: "/ar/search?q=x",
    });
    rerender(<RememberSearch href={null} />);
    expect(mocks.clear).toHaveBeenCalledWith("searchFilters");
  });

  it("keeps an address typed or autofilled before hydration", async () => {
    // Prompt 58 regression: the text was in the DOM but not in state, so the
    // first render after hydration erased it and the form called it invalid.
    mocks.magicLink.mockResolvedValue({ error: null });
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(
      <SignInForm locale="en" next={null} />,
    );
    const field =
      container.querySelector<HTMLInputElement>("#pk-sign-in-email");
    expect(field).not.toBeNull();
    if (field) field.value = "typed@example.test";
    render(<SignInForm locale="en" next={null} />, {
      container,
      hydrate: true,
    });
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    expect(screen.getByRole("textbox")).toHaveValue("typed@example.test");
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    await waitFor(() =>
      expect(mocks.magicLink).toHaveBeenCalledWith(
        expect.objectContaining({ email: "typed@example.test" }),
      ),
    );
    expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid");
    container.remove();
  });

  it("validates a sign-in request, submits without enumeration, and remembers success", async () => {
    mocks.magicLink.mockResolvedValue({ error: null });
    render(<SignInForm locale="en" next="/en/search?q=graph" />);
    const input = screen.getByRole("textbox");
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    fireEvent.change(input, { target: { value: "bad" } });
    fireEvent.submit(input.closest("form")!);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: " member@example.test " } });
    expect(input).not.toHaveAttribute("aria-invalid");
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(mocks.magicLink).toHaveBeenCalledTimes(1));
    expect(mocks.remember).toHaveBeenCalledWith("member@example.test");
    expect(mocks.push).toHaveBeenCalledWith(
      "/en/sign-in/sent?next=%2Fen%2Fsearch%3Fq%3Dgraph",
    );
  });

  it.each([
    [429, "Retry-After", null],
    // Prompt 58: better-auth's own limiter names the header X-Retry-After.
    [429, "X-Retry-After", null],
    [500, null, "failed"],
  ] as const)(
    "handles sign-in HTTP status %s (%s)",
    async (status, header, visible) => {
      mocks.magicLink.mockImplementation(async (options) => {
        options.fetchOptions.onError({
          response: new Response(null, {
            headers: header ? { [header]: "9" } : {},
          }),
        });
        return { error: { status } };
      });
      render(<SignInForm locale="ar" next={null} />);
      await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "member@example.test" },
      });
      fireEvent.submit(screen.getByRole("textbox").closest("form")!);
      await waitFor(() => expect(mocks.magicLink).toHaveBeenCalled());
      if (status === 429) expect(mocks.start).toHaveBeenCalledWith(9);
      else expect(screen.getByRole("alert")).toHaveTextContent(visible!);
    },
  );

  it.each([true, false])(
    "maps thrown sign-in requests with online=%s",
    async (online) => {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: online,
      });
      mocks.magicLink.mockRejectedValue(new Error("synthetic"));
      render(<SignInForm locale="en" next={null} />);
      await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "member@example.test" },
      });
      fireEvent.submit(screen.getByRole("textbox").closest("form")!);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        online ? "failed" : "offline",
      );
    },
  );

  it("ignores sign-in submits while a request or cooldown is active", async () => {
    let finish: ((value: { error: null }) => void) | undefined;
    mocks.magicLink.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { unmount } = render(<SignInForm locale="en" next={null} />);
    const input = screen.getByRole("textbox");
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    fireEvent.change(input, { target: { value: "member@example.test" } });
    fireEvent.submit(input.closest("form")!);
    fireEvent.submit(input.closest("form")!);
    expect(mocks.magicLink).toHaveBeenCalledTimes(1);
    finish?.({ error: null });
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    unmount();

    mocks.remaining = 5;
    render(<SignInForm locale="en" next={null} />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "member@example.test" },
    });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    expect(mocks.magicLink).toHaveBeenCalledTimes(1);
  });

  it("renders sent state with and without an address", async () => {
    const { unmount } = render(<SentPanel locale="en" next={null} />);
    await waitFor(() => expect(screen.getByText(/noEmail/)).toBeVisible());
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    mocks.email = "member@example.test";
    render(<SentPanel locale="ar" next="/ar/member" />);
    await waitFor(() =>
      expect(screen.getByText("member@example.test")).toBeVisible(),
    );
    expect(screen.getByRole("button")).toBeEnabled();
  });

  it.each(["success", "limited", "failed", "throw"] as const)(
    "handles resend outcome %s",
    async (outcome) => {
      mocks.email = "member@example.test";
      mocks.magicLink.mockImplementation(async (options) => {
        if (outcome === "throw") throw new Error("synthetic");
        if (outcome === "limited") {
          options.fetchOptions.onError({
            response: new Response(null, { headers: { "X-Retry-After": "7" } }),
          });
          return { error: { status: 429 } };
        }
        return { error: outcome === "failed" ? { status: 500 } : null };
      });
      render(<SentPanel locale="en" next={null} />);
      await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
      fireEvent.click(screen.getByRole("button"));
      await waitFor(() => expect(mocks.magicLink).toHaveBeenCalled());
      if (outcome === "success")
        expect(await screen.findByText(/\.resent$/)).toBeVisible();
      if (outcome === "limited") expect(mocks.start).toHaveBeenCalledWith(7);
      if (outcome === "failed" || outcome === "throw")
        expect(await screen.findByRole("alert")).toBeVisible();
    },
  );

  it("flags a malformed address on blur but not an empty one", async () => {
    render(<SignInForm locale="en" next={null} autoFocus />);
    const input = screen.getByRole("textbox");
    expect(input).toHaveFocus();
    fireEvent.blur(input);
    expect(input).not.toHaveAttribute("aria-invalid");
    fireEvent.change(input, { target: { value: "name@" } });
    fireEvent.blur(input);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("invalidEmail");
  });

  it("swaps the card to the sent state in place, resends, and goes back", async () => {
    mocks.magicLink.mockResolvedValue({ error: null });
    render(
      <SignInCard
        locale="en"
        next="/en/member"
        header={<h1>title</h1>}
        social={null}
        legal={<p>legal</p>}
      />,
    );
    const input = screen.getByRole("textbox");
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
    fireEvent.change(input, { target: { value: "member@example.test" } });
    fireEvent.submit(input.closest("form")!);
    const heading = await screen.findByRole("heading", { name: /sent\.title/ });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.queryByText("legal")).toBeNull();
    expect(screen.getByText("member@example.test")).toBeVisible();
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      ["prepkit.account.sent.openGmail", "prepkit.account.sent.openOutlook"],
    );
    expect(mocks.start).toHaveBeenCalledWith(30);

    fireEvent.click(screen.getByRole("button", { name: /\.resend$/ }));
    expect(await screen.findByText(/\.resent$/)).toBeVisible();
    expect(mocks.magicLink).toHaveBeenCalledTimes(2);
    expect(mocks.magicLink).toHaveBeenLastCalledWith(
      expect.objectContaining({ email: "member@example.test" }),
    );

    fireEvent.click(screen.getByRole("button", { name: /differentEmail/ }));
    expect(screen.getByRole("textbox")).toHaveFocus();
    expect(screen.getByText("legal")).toBeVisible();
  });

  it("does not resend while the cooldown is active", async () => {
    mocks.email = "member@example.test";
    mocks.remaining = 5;
    render(<SentPanel locale="en" next={null} />);
    await waitFor(() => expect(screen.getByRole("button")).toBeDisabled());
    fireEvent.click(screen.getByRole("button"));
    expect(mocks.magicLink).not.toHaveBeenCalled();
  });

  it.each(["success", "error", "throw"] as const)(
    "handles sign-out outcome %s",
    async (outcome) => {
      if (outcome === "throw")
        mocks.signOut.mockRejectedValue(new Error("synthetic"));
      else
        mocks.signOut.mockResolvedValue({
          error: outcome === "error" ? {} : null,
        });
      render(<SignOutPanel locale="ar" />);
      fireEvent.click(screen.getByRole("button"));
      await waitFor(() => expect(mocks.signOut).toHaveBeenCalled());
      if (outcome === "success") {
        expect(mocks.clearSession).toHaveBeenCalled();
        // Anonymous drafts (landing answer included) leave a shared device.
        expect(mocks.clear).toHaveBeenCalledWith();
        expect(mocks.replace).toHaveBeenCalledWith("/ar/sign-out?done=1");
        expect(mocks.refresh).toHaveBeenCalled();
      } else expect(screen.getByRole("alert")).toBeVisible();
    },
  );

  it("marks continued links and identifies locally consumed links", async () => {
    const { rerender } = render(
      <ContinueSignInLink
        href="/consume"
        token="fixture-token"
        label="Continue"
        pendingLabel="Opening"
      />,
    );
    screen
      .getByRole("link")
      .addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(screen.getByRole("link"));
    expect(mocks.mark).toHaveBeenCalled();
    expect(screen.getByRole("link")).toHaveTextContent("Opening");
    expect(screen.getByRole("link")).toHaveAttribute("aria-disabled", "true");
    rerender(<UsedLinkHint token={null} />);
    expect(screen.queryByText(/usedHere/)).toBeNull();
    mocks.wasConsumed = true;
    rerender(<UsedLinkHint token="fixture-token" />);
    expect(await screen.findByText(/usedHere/)).toBeVisible();
  });

  it("follows the link by itself once, and only in a visible tab", () => {
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    const followed = vi.fn((event: Event) => event.preventDefault());
    document.addEventListener("click", followed);
    try {
      render(
        <ContinueSignInLink
          href="/consume"
          token="fixture-token"
          label="Continue"
          pendingLabel="Opening"
          auto
        />,
      );
      expect(followed).not.toHaveBeenCalled();
      visibility.mockReturnValue("visible");
      fireEvent(document, new Event("visibilitychange"));
      fireEvent(document, new Event("visibilitychange"));
      expect(followed).toHaveBeenCalledTimes(1);
      expect(mocks.mark).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("link")).toHaveTextContent("Opening");
    } finally {
      document.removeEventListener("click", followed);
      visibility.mockRestore();
    }
  });
});
