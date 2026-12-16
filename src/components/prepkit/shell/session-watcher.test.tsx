import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  getSession: vi.fn(),
  pathname: "/en/member/settings" as string | null,
  query: "tab=privacy" as string | null,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => mocks.pathname,
  useSearchParams: () =>
    mocks.query === null ? null : new URLSearchParams(mocks.query),
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { getSession: mocks.getSession },
}));

import { SessionWatcher } from "./session-watcher";

beforeEach(() => {
  vi.useFakeTimers();
  mocks.replace.mockReset();
  mocks.getSession.mockReset().mockResolvedValue({ data: {}, error: null });
  mocks.pathname = "/en/member/settings";
  mocks.query = "tab=privacy";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "visible",
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("session expiry watcher", () => {
  it("redirects on focus only after a successful empty-session response", async () => {
    mocks.getSession.mockResolvedValue({ data: null, error: null });
    render(<SessionWatcher locale="en" />);
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(mocks.replace).toHaveBeenCalledWith(
      "/en/session-expired?next=%2Fen%2Fmember%2Fsettings%3Ftab%3Dprivacy",
    );
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(mocks.getSession).toHaveBeenCalledTimes(1);
  });

  it("keeps the page for auth errors, network failures, and hidden tabs", async () => {
    mocks.getSession
      .mockResolvedValueOnce({ data: null, error: new Error("offline") })
      .mockRejectedValueOnce(new Error("offline"));
    const { unmount } = render(<SessionWatcher locale="ar" />);
    await act(async () => window.dispatchEvent(new Event("focus")));
    await act(async () => window.dispatchEvent(new Event("focus")));
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    await act(async () =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    expect(mocks.replace).not.toHaveBeenCalled();
    unmount();
  });

  it("checks at the fixed interval and clears it on unmount", async () => {
    const clear = vi.spyOn(window, "clearInterval");
    const { unmount } = render(<SessionWatcher locale="en" />);
    await act(async () => vi.advanceTimersByTimeAsync(5 * 60 * 1000));
    expect(mocks.getSession).toHaveBeenCalledTimes(1);
    unmount();
    expect(clear).toHaveBeenCalled();
    clear.mockRestore();
  });

  it("uses the locale root when navigation hooks return no location", async () => {
    mocks.pathname = null;
    mocks.query = null;
    mocks.getSession.mockResolvedValue({ data: null, error: null });
    render(<SessionWatcher locale="ar" />);
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(mocks.replace).toHaveBeenCalledWith("/ar/session-expired");
  });
});
