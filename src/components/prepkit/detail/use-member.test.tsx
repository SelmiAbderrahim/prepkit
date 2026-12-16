import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: { isPending: true, data: null } as any,
  pathname: "/en/listings/fixture",
}));

vi.mock("@/lib/auth-client", () => ({ useSession: () => mocks.session }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));

import { GUEST_STATE_EVENT } from "@/lib/prepkit/guest-state";
import { GUEST_STATE_STORAGE_KEY } from "@/lib/prepkit/roadmap-constants";
import {
  useGuestState,
  useMemberMode,
  useOnline,
  useSignInHref,
} from "./use-member";

beforeEach(() => {
  window.localStorage.clear();
  mocks.session = { isPending: true, data: null };
  mocks.pathname = "/en/listings/fixture";
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: true,
  });
});

describe("detail member browser hooks", () => {
  it("hydrates as loading, then resolves guest and member modes", async () => {
    const hook = renderHook(() => useMemberMode());
    expect(hook.result.current).toBe("loading");
    mocks.session = { isPending: false, data: null };
    hook.rerender();
    expect(hook.result.current).toBe("guest");
    mocks.session = { isPending: false, data: { user: { id: "member" } } };
    hook.rerender();
    expect(hook.result.current).toBe("member");
  });

  it("reads, writes and refreshes guest state across custom and storage events", async () => {
    const hook = renderHook(() => useGuestState());
    await waitFor(() => expect(hook.result.current[0].kind).toBe("ready"));
    const state = {
      version: 1 as const,
      favorites: [
        {
          targetType: "listing" as const,
          targetId: "34000000-0000-4000-8000-000000000301",
        },
      ],
      progress: [],
    };
    act(() => expect(hook.result.current[1](state)).toBe(true));
    await waitFor(() =>
      expect(hook.result.current[0]).toEqual({ kind: "ready", state }),
    );
    window.localStorage.removeItem(GUEST_STATE_STORAGE_KEY);
    act(() => window.dispatchEvent(new StorageEvent("storage")));
    await waitFor(() =>
      expect(hook.result.current[0]).toEqual({
        kind: "ready",
        state: { version: 1, favorites: [], progress: [] },
      }),
    );
    act(() => window.dispatchEvent(new Event(GUEST_STATE_EVENT)));
    hook.unmount();
  });

  it("tracks reconnect state", async () => {
    const hook = renderHook(() => useOnline());
    expect(hook.result.current).toBe(true);
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    act(() => window.dispatchEvent(new Event("offline")));
    expect(hook.result.current).toBe(false);
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    act(() => window.dispatchEvent(new Event("online")));
    expect(hook.result.current).toBe(true);
    hook.unmount();
  });

  it("builds safe locale return paths with optional report reopening", () => {
    expect(renderHook(() => useSignInHref("en")).result.current).toContain(
      encodeURIComponent("/en/listings/fixture"),
    );
    expect(
      renderHook(() => useSignInHref("en", { report: "1" })).result.current,
    ).toContain(encodeURIComponent("/en/listings/fixture?report=1"));
    mocks.pathname = null as never;
    expect(renderHook(() => useSignInHref("ar")).result.current).toContain(
      encodeURIComponent("/ar"),
    );
  });
});
