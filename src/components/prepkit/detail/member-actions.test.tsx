import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mode: "guest" as "guest" | "member" | "loading",
  guest: {
    kind: "ready",
    state: { version: 1, favorites: [], progress: [] },
  } as any,
  writeGuest: vi.fn(() => true),
  favoriteQuery: {} as any,
  progressQuery: {} as any,
  upvoteQuery: {} as any,
  favoriteMutate: vi.fn(),
  progressMutate: vi.fn(),
  upvoteMutate: vi.fn(),
  reportMutate: vi.fn(),
  mergeMutate: vi.fn(),
  favoriteSetData: vi.fn(),
  progressSetData: vi.fn(),
  upvoteSetData: vi.fn(),
  invalidate: vi.fn(),
  cancelOrder: [] as string[],
  mutationPending: false,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (namespace: string) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) =>
        `${namespace}.${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
      {
        rich: (key: string, values: Record<string, () => ReactNode>) => (
          <>
            {`${namespace}.${key} `}
            {Object.values(values).map((render) => render())}
          </>
        ),
      },
    ),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/en/listings/fixture",
}));
vi.mock("./use-member", () => ({
  useMemberMode: () => mocks.mode,
  useGuestState: () => [mocks.guest, mocks.writeGuest],
  useSignInHref: () => "/en/sign-in?next=%2Fen%2Flistings%2Ffixture",
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    useUtils: () => ({
      roadmaps: {
        favoriteState: {
          setData: (...args: unknown[]) => {
            mocks.cancelOrder.push("setData:favoriteState");
            return mocks.favoriteSetData(...args);
          },
          cancel: async () => {
            mocks.cancelOrder.push("cancel:favoriteState");
          },
        },
        progress: {
          setData: mocks.progressSetData,
          cancel: async () => {
            mocks.cancelOrder.push("cancel:progress");
          },
        },
        invalidate: (...args: unknown[]) => {
          mocks.cancelOrder.push("invalidate");
          return mocks.invalidate(...args);
        },
      },
      listings: {
        upvoteState: {
          setData: (...args: unknown[]) => {
            mocks.cancelOrder.push("setData:upvoteState");
            return mocks.upvoteSetData(...args);
          },
          cancel: async () => {
            mocks.cancelOrder.push("cancel:upvoteState");
          },
        },
      },
    }),
    roadmaps: {
      favoriteState: { useQuery: () => mocks.favoriteQuery },
      progress: { useQuery: () => mocks.progressQuery },
      toggleFavorite: {
        useMutation: () => ({
          isPending: mocks.mutationPending,
          mutate: mocks.favoriteMutate,
        }),
      },
      setNodeComplete: {
        useMutation: () => ({
          isPending: mocks.mutationPending,
          mutate: mocks.progressMutate,
        }),
      },
      mergeGuestState: {
        useMutation: () => ({
          isPending: mocks.mutationPending,
          mutate: mocks.mergeMutate,
        }),
      },
    },
    listings: {
      upvoteState: { useQuery: () => mocks.upvoteQuery },
      setUpvote: {
        useMutation: () => ({
          isPending: mocks.mutationPending,
          mutate: mocks.upvoteMutate,
        }),
      },
    },
    submissions: {
      report: {
        useMutation: () => ({
          isPending: mocks.mutationPending,
          mutate: mocks.reportMutate,
        }),
      },
    },
  },
}));

import { emptyGuestState } from "@/lib/prepkit/guest-state";
import { ActionMessage, useStateText } from "./action-message";
import { FavoriteToggle } from "./favorite-toggle";
import { GuestSyncOffer } from "./guest-sync-offer";
import { ReportEntry } from "./report-entry";
import {
  ContinueButton,
  ExpandAllToggle,
  MarkDoneButton,
  ProgressSummary,
  RoadmapProgressProvider,
  StepNav,
  TimelineStep,
  progressPercent,
} from "./roadmap-progress";
import { UpvoteButton } from "./upvote-button";

const TARGET = "34000000-0000-4000-8000-000000000201";
const NODE = "34000000-0000-4000-8000-000000000202";

function error(code: string, extra: Record<string, unknown> = {}) {
  return { data: { code, ...extra } };
}

/** Prompt 66: a step is marked with a named button, not a checkbox. */
function markButton() {
  return screen.getByRole("button", { name: /markDoneNamed|markNotDoneNamed/ });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mode = "guest";
  mocks.guest = { kind: "ready", state: emptyGuestState() };
  mocks.writeGuest.mockReturnValue(true);
  mocks.mutationPending = false;
  mocks.favoriteQuery = {
    data: { favorite: false },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
  mocks.progressQuery = {
    data: [],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
  mocks.upvoteQuery = {
    data: { upvoted: false, upvotes: 2 },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: true,
  });
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/en/listings/fixture");
});

describe("favorite and sync interactions", () => {
  it("stores a guest favorite locally and reports a blocked write", () => {
    const view = render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /favorite.save/ }));
    expect(mocks.writeGuest).toHaveBeenCalledWith(
      expect.objectContaining({
        favorites: [{ targetType: "listing", targetId: TARGET }],
      }),
    );
    mocks.writeGuest.mockReturnValue(false);
    view.rerender(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /favorite.save/ }));
    expect(screen.getByRole("status")).toHaveTextContent("favorite.failed");
  });

  it("optimistically saves for a member and rolls back on a server error", async () => {
    mocks.mode = "member";
    render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    const button = screen.getByRole("button", { name: /favorite.save/ });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    const options = mocks.favoriteMutate.mock.calls[0]?.[1];
    act(() => options.onError(error("UNAUTHORIZED")));
    await waitFor(() =>
      expect(button).toHaveAttribute("aria-pressed", "false"),
    );
    expect(screen.getByRole("link", { name: /signInAction/ })).toBeVisible();
  });

  it("removes saved guest and member favorites and honors loaded member state", () => {
    mocks.guest = {
      kind: "ready",
      state: {
        version: 1,
        favorites: [{ targetType: "listing", targetId: TARGET }],
        progress: [],
      },
    };
    const view = render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /favorite.saved/ }));
    expect(mocks.writeGuest).toHaveBeenCalledWith(emptyGuestState());
    view.unmount();

    mocks.mode = "member";
    mocks.favoriteQuery.data = { favorite: true };
    render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /favorite.saved/ }));
    expect(
      screen.getByRole("button", { name: /favorite.save/ }),
    ).toHaveAttribute("aria-pressed", "false");
    const options = mocks.favoriteMutate.mock.calls[0]?.[1];
    act(() => options.onSuccess({ favorite: false }));
    expect(mocks.favoriteSetData).toHaveBeenCalledWith(
      { targetType: "listing", targetId: TARGET },
      { favorite: false },
    );
  });

  it("falls back to unsaved when a member favorite query has no row and confirms a save", () => {
    mocks.mode = "member";
    mocks.favoriteQuery.data = undefined;
    render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /favorite.save/ }));
    const options = mocks.favoriteMutate.mock.calls[0]?.[1];
    act(() => options.onSuccess({ favorite: true }));
    expect(screen.getByRole("status")).toHaveTextContent("favorite.account");
  });

  it("handles loading, unavailable guest state, offline members, successful saves, load retry, and retry actions", async () => {
    mocks.mode = "loading";
    const view = render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    // Busy, not disabled, so keyboard focus survives; a press does nothing.
    const busySave = screen.getByRole("button");
    expect(busySave).toHaveAttribute("aria-disabled", "true");
    expect(busySave).not.toBeDisabled();
    busySave.focus();
    fireEvent.click(busySave);
    expect(busySave).toHaveFocus();
    expect(mocks.favoriteMutate).not.toHaveBeenCalled();
    expect(screen.getByText(/favorite.checking/)).toBeInTheDocument();

    mocks.mode = "guest";
    mocks.guest = { kind: "unavailable" };
    view.rerender(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("status")).toHaveTextContent("favorite.failed");
    fireEvent.click(screen.getByRole("button", { name: /states.retry/ }));
    expect(mocks.favoriteMutate).toHaveBeenCalledTimes(1);
    mocks.favoriteMutate.mockClear();

    mocks.mode = "member";
    mocks.guest = { kind: "ready", state: emptyGuestState() };
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    view.rerender(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /favorite.save/ }));
    expect(screen.getByRole("status")).toHaveTextContent("states.offline");
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    fireEvent.click(screen.getByRole("button", { name: /favorite.save/ }));
    const options = mocks.favoriteMutate.mock.calls[0]?.[1];
    act(() => options.onSuccess({ favorite: true }));
    expect(mocks.favoriteSetData).toHaveBeenCalledWith(
      { targetType: "listing", targetId: TARGET },
      { favorite: true },
    );

    mocks.favoriteQuery.isError = true;
    mocks.favoriteQuery.error = error("INTERNAL_SERVER_ERROR");
    view.unmount();
    render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /states.retry/ }));
    expect(mocks.favoriteQuery.refetch).toHaveBeenCalled();
  });

  it("merges guest work only after server success and preserves it at the limit", async () => {
    mocks.mode = "member";
    mocks.guest = {
      kind: "ready",
      state: {
        version: 1,
        favorites: [{ targetType: "listing", targetId: TARGET }],
        progress: [{ roadmapId: TARGET, completedNodeIds: [NODE] }],
      },
    };
    render(<GuestSyncOffer />);
    const action = await screen.findByRole("button", { name: /sync.action/ });
    fireEvent.click(action);
    let options = mocks.mergeMutate.mock.calls[0]?.[1];
    act(() => options.onError(error("TOO_MANY_REQUESTS")));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "states.rateLimit",
    );
    expect(mocks.writeGuest).not.toHaveBeenCalled();
    fireEvent.click(action);
    options = mocks.mergeMutate.mock.calls[1]?.[1];
    mocks.cancelOrder.length = 0;
    act(() => options.onSuccess());
    await waitFor(() =>
      expect(mocks.writeGuest).toHaveBeenCalledWith(emptyGuestState()),
    );
    await waitFor(() => expect(mocks.invalidate).toHaveBeenCalled());
    // Prompt 58 regression (prompt 33): in-flight pre-merge reads are
    // cancelled before the refetch, or the merged item shows as unsaved.
    expect(mocks.cancelOrder).toEqual([
      "cancel:favoriteState",
      "cancel:progress",
      "invalidate",
    ]);
  });

  it("covers sync hidden, unsupported, offline, generic failure, pending, success, and dismissal states", async () => {
    mocks.mode = "guest";
    const guestView = render(<GuestSyncOffer />);
    expect(guestView.container).toBeEmptyDOMElement();
    guestView.unmount();

    mocks.mode = "member";
    mocks.guest = { kind: "unsupported" };
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementationOnce(() => {
        throw new Error("blocked");
      });
    const view = render(<GuestSyncOffer />);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "sync.unsupported",
    );
    getItem.mockRestore();

    mocks.guest = {
      kind: "ready",
      state: {
        version: 1,
        favorites: [{ targetType: "listing", targetId: TARGET }],
        progress: [],
      },
    };
    view.rerender(<GuestSyncOffer />);
    const action = screen.getByRole("button", { name: /sync.action/ });
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    fireEvent.click(action);
    expect(screen.getByRole("status")).toHaveTextContent("states.offline");
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    fireEvent.click(screen.getByRole("button", { name: /sync.action/ }));
    act(() =>
      mocks.mergeMutate.mock.calls[0]?.[1].onError(
        error("INTERNAL_SERVER_ERROR"),
      ),
    );
    expect(screen.getByRole("status")).toHaveTextContent("sync.failed");
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementationOnce(() => {
        throw new Error("blocked");
      });
    fireEvent.click(screen.getByRole("button", { name: /sync.dismiss/ }));
    setItem.mockRestore();
    expect(screen.queryByText(/sync.body/)).toBeNull();
    expect(window.sessionStorage.length).toBe(0);

    view.unmount();
    window.sessionStorage.clear();
    mocks.mutationPending = true;
    render(<GuestSyncOffer />);
    expect(
      await screen.findByRole("button", { name: /sync.pending/ }),
    ).toBeDisabled();
  });
});

describe("roadmap progress", () => {
  function progress(children: ReactNode) {
    return render(
      <RoadmapProgressProvider roadmapId={TARGET} nodeIds={[NODE]}>
        {children}
      </RoadmapProgressProvider>,
    );
  }

  it("computes guest progress and supports native keyboard-complete toggles", () => {
    mocks.guest = {
      kind: "ready",
      state: {
        version: 1,
        favorites: [],
        progress: [{ roadmapId: TARGET, completedNodeIds: [NODE] }],
      },
    };
    progress(
      <>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={3} />
      </>,
    );
    expect(markButton()).toHaveAttribute("data-done");
    expect(
      screen.getByRole("progressbar", { name: /summary 1 3 33/ }),
    ).toHaveAttribute("value", "1");
    fireEvent.click(markButton());
    expect(mocks.writeGuest).toHaveBeenCalledWith(
      expect.objectContaining({ progress: [] }),
    );
  });

  it("reloads on a stale version and exposes retry for a generic failure", async () => {
    mocks.mode = "member";
    progress(
      <>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={1} />
      </>,
    );
    fireEvent.click(markButton());
    act(() =>
      mocks.progressMutate.mock.calls[0]?.[1].onError(error("CONFLICT")),
    );
    await waitFor(() => expect(mocks.progressQuery.refetch).toHaveBeenCalled());
    expect(screen.getByRole("alert")).toHaveTextContent("progress.conflict");
  });

  it("covers loading, empty totals, unavailable guests, offline writes, server success variants, and retry", async () => {
    mocks.mode = "loading";
    const { rerender } = progress(
      <>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={0} />
      </>,
    );
    expect(markButton()).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/progress.loading/)).toBeVisible();

    mocks.mode = "guest";
    mocks.guest = { kind: "unavailable" };
    rerender(
      <RoadmapProgressProvider roadmapId={TARGET} nodeIds={[NODE]}>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={0} />
      </RoadmapProgressProvider>,
    );
    fireEvent.click(markButton());
    expect(screen.getByRole("alert")).toHaveTextContent("progress.failed");

    mocks.mode = "member";
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    rerender(
      <RoadmapProgressProvider roadmapId={TARGET} nodeIds={[NODE]}>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={1} />
      </RoadmapProgressProvider>,
    );
    fireEvent.click(markButton());
    expect(screen.getByRole("alert")).toHaveTextContent("states.offline");
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    mocks.cancelOrder.length = 0;
    fireEvent.click(markButton());
    // An in-flight progress read is cancelled when the write starts and
    // again before the saved row is written, so it cannot land on top.
    expect(mocks.cancelOrder).toEqual(["cancel:progress"]);
    let options = mocks.progressMutate.mock.calls[0]?.[1];
    act(() => options.onSuccess({ version: 1, completedNodeIds: [NODE] }));
    expect(mocks.cancelOrder).toEqual(["cancel:progress", "cancel:progress"]);
    expect(mocks.progressSetData).toHaveBeenCalled();
    fireEvent.click(markButton());
    options = mocks.progressMutate.mock.calls[1]?.[1];
    act(() => options.onSuccess(null));
    expect(mocks.progressQuery.refetch).toHaveBeenCalled();
    fireEvent.click(markButton());
    options = mocks.progressMutate.mock.calls[2]?.[1];
    act(() => options.onError(error("INTERNAL_SERVER_ERROR")));
    fireEvent.click(screen.getByRole("button", { name: /states.retry/ }));
    expect(mocks.progressMutate).toHaveBeenCalledTimes(4);
  });

  it("covers failed guest persistence, member unchecking, progress load recovery, and missing context", () => {
    mocks.writeGuest.mockReturnValue(false);
    const guestView = progress(
      <>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={1} />
      </>,
    );
    fireEvent.click(markButton());
    expect(screen.getByRole("alert")).toHaveTextContent("progress.failed");
    guestView.unmount();

    mocks.mode = "member";
    mocks.progressQuery.data = [{ version: 2, completedNodeIds: [NODE] }];
    const memberView = progress(
      <>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={1} />
      </>,
    );
    fireEvent.click(markButton());
    expect(markButton()).not.toHaveAttribute("data-done");
    memberView.unmount();

    mocks.progressQuery.isError = true;
    mocks.progressQuery.error = error("INTERNAL_SERVER_ERROR");
    progress(<ProgressSummary locale="en" total={1} />);
    fireEvent.click(screen.getByRole("button", { name: /states.retry/ }));
    expect(mocks.progressQuery.refetch).toHaveBeenCalled();

    expect(() =>
      render(<MarkDoneButton nodeId={NODE} title="Orphan" />),
    ).toThrow("RoadmapProgressProvider is missing");
  });
});

describe("roadmap progress display (prompt 62 P1-30)", () => {
  it("never rounds started work to 0% or unfinished work to 100%", () => {
    expect(progressPercent(0, 269)).toEqual({
      ratio: 0,
      whole: 0,
      belowOne: false,
    });
    expect(progressPercent(1, 269)).toMatchObject({
      whole: 0,
      belowOne: true,
    });
    expect(progressPercent(268, 269)).toMatchObject({
      whole: 99,
      belowOne: false,
    });
    expect(progressPercent(269, 269).whole).toBe(100);
    expect(progressPercent(0, 0)).toEqual({
      ratio: 0,
      whole: 0,
      belowOne: false,
    });
  });

  it("says <1% through the localized catalog and keeps one fixed status slot", () => {
    mocks.mode = "member";
    mocks.progressQuery.data = [{ version: 1, completedNodeIds: [NODE] }];
    const { container } = render(
      <RoadmapProgressProvider roadmapId={TARGET} nodeIds={[NODE]}>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={269} />
      </RoadmapProgressProvider>,
    );
    expect(
      screen.getByRole("progressbar", {
        name: "prepkit.detail.progress.summary 1 269 prepkit.detail.progress.percentBelowOne 1%",
      }),
    ).toBeInTheDocument();
    // SF.11: the slot is in the markup before any save, so "Saving…" and
    // "Saved" replace each other in place instead of inserting a line.
    const slot = container.querySelector("[data-pk-status-slot]");
    expect(slot).toHaveAttribute("data-state", "idle");
    fireEvent.click(markButton());
    expect(container.querySelector("[data-pk-status-slot]")).toBe(slot);
    expect(slot).toHaveAttribute("data-state", "saving");
    act(() =>
      mocks.progressMutate.mock.calls[0]?.[1].onSuccess({
        version: 2,
        completedNodeIds: [],
      }),
    );
    expect(slot).toHaveAttribute("data-state", "saved");
    expect(screen.getByRole("status")).toHaveTextContent("ui.status.saved");
  });
});

describe("roadmap progress writes", () => {
  function member(version: number, completedNodeIds: string[]) {
    mocks.mode = "member";
    mocks.progressQuery.data = [{ version, completedNodeIds }];
    return render(
      <RoadmapProgressProvider roadmapId={TARGET} nodeIds={[NODE]}>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
        <ProgressSummary locale="en" total={1} />
      </RoadmapProgressProvider>,
    );
  }
  it("writes a first step as version zero", () => {
    mocks.mode = "member";
    mocks.progressQuery.data = [];
    render(
      <RoadmapProgressProvider roadmapId={TARGET} nodeIds={[NODE]}>
        <MarkDoneButton nodeId={NODE} title="Synthetic step" />
      </RoadmapProgressProvider>,
    );
    fireEvent.click(markButton());
    expect(mocks.progressMutate.mock.calls[0]?.[0]).toMatchObject({
      expectedVersion: 0,
    });
    act(() =>
      mocks.progressMutate.mock.calls[0]?.[1].onSuccess({
        version: 1,
        completedNodeIds: [NODE],
      }),
    );
    expect(mocks.progressSetData).toHaveBeenCalledWith({ roadmapId: TARGET }, [
      { version: 1, completedNodeIds: [NODE] },
    ]);
  });

  it("retries a refused write and keeps the step", () => {
    member(1, []);
    fireEvent.click(markButton());
    act(() =>
      mocks.progressMutate.mock.calls[0]?.[1].onError(
        error("INTERNAL_SERVER_ERROR"),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /states.retry/ }));
    expect(mocks.progressMutate).toHaveBeenCalledTimes(2);
    act(() =>
      mocks.progressMutate.mock.calls[1]?.[1].onSuccess({
        version: 2,
        completedNodeIds: [NODE],
      }),
    );
    expect(mocks.progressSetData).toHaveBeenCalledWith({ roadmapId: TARGET }, [
      { version: 2, completedNodeIds: [NODE] },
    ]);
  });
});

describe("upvote and report handoff", () => {
  it("preserves the server-localized count through the hydration render", () => {
    mocks.upvoteQuery.data = undefined;
    const html = renderToString(
      <UpvoteButton
        locale="ar"
        listingId={TARGET}
        title="Fixture"
        initialCount={2}
        initialCountLabel="صوتان"
      />,
    );
    expect(html).toContain("صوتان");
    expect(html).not.toContain("upvote.count 2");
  });

  it("asks a guest to sign in only after an upvote press", () => {
    render(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={2}
      />,
    );
    expect(screen.queryByRole("link", { name: /signInAction/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /upvote.label/ }));
    expect(screen.getByRole("link", { name: /signInAction/ })).toBeVisible();
  });

  it("rolls an optimistic member upvote back on rate limit", async () => {
    mocks.mode = "member";
    render(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={2}
      />,
    );
    const button = screen.getByRole("button", { name: /upvote.label/ });
    fireEvent.click(button);
    expect(screen.getByText(/count 3/)).toBeVisible();
    act(() =>
      mocks.upvoteMutate.mock.calls[0]?.[1].onError(error("TOO_MANY_REQUESTS")),
    );
    await waitFor(() => expect(screen.getByText(/count 2/)).toBeVisible());
    expect(screen.getByRole("status")).toHaveTextContent("states.rateLimit");
  });

  it("drops an in-flight read of the vote before writing and before storing the result", () => {
    // Prompt 58 (D54, from prompt 33): after a reconnect the automatic
    // refetch could answer with the old vote after the write had succeeded,
    // and the button showed "not upvoted" for a vote the server had stored.
    mocks.mode = "member";
    mocks.cancelOrder.length = 0;
    render(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={2}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /upvote.label/ }));
    expect(mocks.cancelOrder).toEqual(["cancel:upvoteState"]);
    expect(mocks.upvoteMutate).toHaveBeenCalledOnce();
    act(() =>
      mocks.upvoteMutate.mock.calls[0]?.[1].onSuccess({
        upvoted: true,
        upvotes: 3,
      }),
    );
    expect(mocks.cancelOrder).toEqual([
      "cancel:upvoteState",
      "cancel:upvoteState",
      "setData:upvoteState",
    ]);
    expect(mocks.upvoteSetData).toHaveBeenCalledWith(
      { listingId: TARGET },
      { upvoted: true, upvotes: 3 },
    );
  });

  it("drops an in-flight read of the saved state around a member save", () => {
    mocks.mode = "member";
    mocks.cancelOrder.length = 0;
    render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /favorite.save/ }));
    expect(mocks.cancelOrder).toEqual(["cancel:favoriteState"]);
    act(() =>
      mocks.favoriteMutate.mock.calls[0]?.[1].onSuccess({ favorite: true }),
    );
    expect(mocks.cancelOrder).toEqual([
      "cancel:favoriteState",
      "cancel:favoriteState",
      "setData:favoriteState",
    ]);
    expect(mocks.favoriteSetData).toHaveBeenCalledWith(
      { targetType: "listing", targetId: TARGET },
      { favorite: true },
    );
  });

  it("covers loading, offline, idempotent counts, success, query error retry, and mutation retry", () => {
    mocks.mode = "loading";
    const { rerender } = render(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={0}
      />,
    );
    // Busy, not disabled, so keyboard focus survives; a press does nothing.
    const busyVote = screen.getByRole("button");
    expect(busyVote).toHaveAttribute("aria-disabled", "true");
    expect(busyVote).not.toBeDisabled();
    busyVote.focus();
    fireEvent.click(busyVote);
    expect(busyVote).toHaveFocus();
    expect(mocks.upvoteMutate).not.toHaveBeenCalled();
    mocks.mode = "member";
    mocks.upvoteQuery.data = { upvoted: true, upvotes: 0 };
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    rerender(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={0}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("status")).toHaveTextContent("states.offline");
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    fireEvent.click(screen.getByRole("button", { name: /upvote.upvoted/ }));
    const options = mocks.upvoteMutate.mock.calls[0]?.[1];
    act(() => options.onSuccess({ upvoted: false, upvotes: 0 }));
    expect(mocks.upvoteSetData).toHaveBeenCalled();
    mocks.upvoteQuery.isError = true;
    mocks.upvoteQuery.error = error("INTERNAL_SERVER_ERROR");
    rerender(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={0}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /states.retry/ }));
    expect(mocks.upvoteQuery.refetch).toHaveBeenCalled();
  });

  it("uses the initial count without query data and retries a failed mutation", () => {
    mocks.mode = "member";
    mocks.upvoteQuery.data = undefined;
    render(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={4}
      />,
    );
    expect(screen.getByText(/count 4/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /upvote.label/ }));
    act(() =>
      mocks.upvoteMutate.mock.calls[0]?.[1].onError(
        error("INTERNAL_SERVER_ERROR"),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /states.retry/ }));
    expect(mocks.upvoteMutate).toHaveBeenCalledTimes(2);
  });

  it("decrements a positive member count when removing an upvote", () => {
    mocks.mode = "member";
    mocks.upvoteQuery.data = { upvoted: true, upvotes: 2 };
    render(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={0}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /upvote.upvoted/ }));
    expect(screen.getByText(/count 1/)).toBeVisible();
  });

  it("keeps the counter stable when a fresher query already has the desired vote", () => {
    mocks.mode = "member";
    mocks.upvoteQuery.data = { upvoted: false, upvotes: 4 };
    render(
      <UpvoteButton
        locale="en"
        listingId={TARGET}
        title="Fixture"
        initialCount={0}
      />,
    );
    mocks.upvoteQuery.data = { upvoted: true, upvotes: 4 };
    fireEvent.click(screen.getByRole("button", { name: /upvote.label/ }));
    expect(screen.getByText(/count 4/)).toBeVisible();
  });

  it("prefills the reported item, validates details, and submits an idempotent member report", async () => {
    mocks.mode = "member";
    render(
      <ReportEntry
        locale="en"
        targetType="company"
        targetId={TARGET}
        title="Synthetic company"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /report.open/ }));
    expect(screen.getByText(/Synthetic company/)).toBeVisible();
    // Prompt 70 P2-8: a broken link needs no details; other reasons do.
    expect(
      screen.getByRole("textbox", { name: /detailsOptional/ }),
    ).not.toBeRequired();
    fireEvent.click(screen.getByRole("radio", { name: /incorrect/ }));
    expect(screen.getByRole("textbox")).toBeRequired();
    fireEvent.click(screen.getByRole("button", { name: /report.send/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("report.required");
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "The dated policy source should be checked." },
    });
    fireEvent.click(screen.getByRole("radio", { name: /outdated_policy/ }));
    fireEvent.click(screen.getByRole("button", { name: /report.send/ }));
    expect(mocks.reportMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: "company",
        targetId: TARGET,
        reason: "outdated_policy",
        details: "The dated policy source should be checked.",
      }),
      expect.anything(),
    );
    act(() => mocks.reportMutate.mock.calls[0]?.[1].onSuccess());
    expect(await screen.findByText(/report.sent/)).toBeVisible();
  });

  it("restores and clears drafts, rejects secret-shaped persistence, retries conflicts, handles offline, and starts another", async () => {
    const key = `prepkit.report.v1.company.${TARGET}`;
    window.sessionStorage.setItem(
      key,
      JSON.stringify({
        reason: "incorrect",
        details: "Saved correction",
        requestId: "report:saved",
      }),
    );
    window.history.replaceState(null, "", "/en/listings/fixture?report=1");
    mocks.mode = "member";
    render(
      <ReportEntry
        locale="en"
        targetType="company"
        targetId={TARGET}
        title="Synthetic company"
      />,
    );
    expect(await screen.findByDisplayValue("Saved correction")).toBeVisible();
    expect(window.location.search).toBe("");
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "sk-proj-secret-shaped" },
    });
    expect(window.sessionStorage.getItem(key)).toBeNull();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Safe correction" },
    });
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    fireEvent.click(screen.getByRole("button", { name: /report.send/ }));
    expect(screen.getByRole("status")).toHaveTextContent("states.offline");
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    fireEvent.click(screen.getByRole("button", { name: /report.send/ }));
    act(() => mocks.reportMutate.mock.calls[0]?.[1].onError(error("CONFLICT")));
    expect(screen.getByRole("status")).toHaveTextContent("report.failed");
    fireEvent.click(screen.getByRole("button", { name: /report.send/ }));
    act(() => mocks.reportMutate.mock.calls[1]?.[1].onSuccess());
    fireEvent.click(
      await screen.findByRole("button", { name: /report.close/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: /report.open/ }));
    fireEvent.click(
      await screen.findByRole("button", { name: /report.another/ }),
    );
    expect(screen.getByRole("textbox")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: /report.close/ }));
    expect(screen.getByRole("button", { name: /report.open/ })).toBeVisible();
  });

  it("handles malformed or blocked drafts and guest, loading, and pending submit branches", () => {
    const key = `prepkit.report.v1.listing.${TARGET}`;
    window.sessionStorage.setItem(key, "{");
    const guestView = render(
      <ReportEntry
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /report.open/ }));
    expect(screen.getByText(/report.signInNote/)).toBeVisible();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Guest correction" },
    });
    fireEvent.click(screen.getByRole("button", { name: /report.signIn/ }));
    guestView.unmount();

    window.sessionStorage.setItem(
      key,
      JSON.stringify({ reason: 1, details: [], requestId: null }),
    );
    mocks.mode = "loading";
    const loadingView = render(
      <ReportEntry
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /report.open/ }));
    expect(
      screen.getByRole("button", { name: /report.signIn/ }),
    ).toBeDisabled();
    loadingView.unmount();

    mocks.mode = "member";
    mocks.mutationPending = true;
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementationOnce(() => {
        throw new Error("blocked");
      });
    render(
      <ReportEntry
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Fixture"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /report.open/ }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Member correction" },
    });
    expect(
      screen.getByRole("button", { name: /report.sending/ }),
    ).toBeDisabled();
    setItem.mockRestore();
  });
});

describe("compact card favorites", () => {
  it("keeps a named icon toggle and saves guests through the existing favorite workflow", () => {
    mocks.mode = "guest";
    render(
      <FavoriteToggle
        locale="en"
        targetType="listing"
        targetId={TARGET}
        title="Card resource"
        compact
      />,
    );
    const button = screen.getByRole("button", {
      name: /favorite.save.*Card resource/,
    });
    // Prompt 70 P1-1: the 44px square is the `pk-btn-icon` size class.
    expect(button).toHaveClass("pk-btn-icon");
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    expect(mocks.writeGuest).toHaveBeenCalledWith(
      expect.objectContaining({
        favorites: expect.arrayContaining([
          expect.objectContaining({ targetType: "listing", targetId: TARGET }),
        ]),
      }),
    );
  });
});

describe("action status semantics", () => {
  it("renders sign-in and retry recovery actions and localizes every state", () => {
    function Harness() {
      const state = useStateText();
      return (
        <>
          <ActionMessage
            notice={{
              tone: "error",
              kind: "signIn",
              text: state("signIn", ""),
            }}
            signInHref="/sign-in"
          />
          <ActionMessage
            notice={{ tone: "error", kind: "retry", text: "retry me" }}
            onRetry={vi.fn()}
          />
          <span>{state("gone", "")}</span>
          <span>{state("rateLimit", "")}</span>
          <span>{state("offline", "")}</span>
          <span>{state("conflict", "fallback")}</span>
        </>
      );
    }
    render(<Harness />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/sign-in");
    expect(screen.getByRole("button", { name: /states.retry/ })).toBeVisible();
    expect(screen.getByText("fallback")).toBeVisible();
  });
});

describe("roadmap timeline steps and continue action (prompt 66)", () => {
  const CHILD = "34000000-0000-4000-8000-000000000203";
  const SECOND = "34000000-0000-4000-8000-000000000204";
  const SECOND_CHILD = "34000000-0000-4000-8000-000000000205";
  const STEPS = [
    {
      id: CHILD,
      title: "First child",
      number: 1,
      anchor: "step-1-first-child",
      sectionId: NODE,
    },
    {
      id: SECOND_CHILD,
      title: "Second child",
      number: 2,
      anchor: "step-2-second-child",
      sectionId: SECOND,
    },
  ];

  beforeEach(() => {
    mocks.mode = "guest";
    mocks.writeGuest.mockReturnValue(true);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
      run(0);
      return 0;
    });
    Element.prototype.scrollIntoView = vi.fn();
  });

  // Prompt 64 P0-3 still holds: a group is a heading, not a step. An older
  // guest record that lists a group id (NODE) is ignored, never counted.
  function tree() {
    return (
      <RoadmapProgressProvider
        roadmapId={TARGET}
        nodeIds={[CHILD, SECOND_CHILD]}
        steps={STEPS}
        groups={[
          { id: NODE, title: "First", stepIds: [CHILD] },
          { id: SECOND, title: "Second", stepIds: [SECOND_CHILD] },
        ]}
      >
        <ProgressSummary locale="en" total={2} />
        <ContinueButton />
        <ExpandAllToggle />
        <StepNav />
        <ol>
          <TimelineStep nodeId={CHILD} level={3} meta="first meta">
            <p>First body</p>
          </TimelineStep>
          <TimelineStep nodeId={SECOND_CHILD} level={3}>
            <p>Second body</p>
          </TimelineStep>
        </ol>
      </RoadmapProgressProvider>
    );
  }

  function guestDone(ids: string[]) {
    mocks.guest = {
      kind: "ready",
      state: {
        version: 1,
        favorites: [],
        progress: [{ roadmapId: TARGET, completedNodeIds: ids }],
      },
    };
  }

  const header = (name: RegExp) =>
    screen.getByRole("button", { name, expanded: undefined });

  it("numbers steps, marks status, opens the current step and keeps closed bodies in the DOM", async () => {
    guestDone([NODE, CHILD]);
    const { container } = render(tree());
    const first = header(/^First child/);
    const second = header(/^Second child/);
    await waitFor(() =>
      expect(second).toHaveAttribute("aria-expanded", "true"),
    );
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(first).toHaveAttribute("id", `roadmap-node-${CHILD}`);
    expect(first).toHaveAttribute("aria-controls", `step-body-${CHILD}`);
    expect(container.querySelector("#step-1-first-child")).toHaveAttribute(
      "data-status",
      "done",
    );
    expect(container.querySelector("#step-2-second-child")).toHaveAttribute(
      "data-status",
      "current",
    );
    // The group id in the old guest record is not counted: 1 of 2.
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
    // A closed body stays in the markup (find-in-page), just hidden.
    const firstBody = container.querySelector(`#step-body-${CHILD}`);
    expect(firstBody).toHaveAttribute("hidden", "until-found");
    expect(screen.getByText("First body")).not.toBeVisible();
    // One card open at a time unless "Expand all" is on.
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(second).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("First body")).toBeVisible();
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "false");
    // There is no checkbox anywhere on the timeline.
    expect(screen.queryByRole("checkbox", { hidden: true })).toBeNull();
  });

  it("turns a body closed at hydration into until-found after the first task", async () => {
    guestDone([]);
    const { container } = render(tree());
    const closed = container.querySelector(`#step-body-${SECOND_CHILD}`);
    expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "false");
    // Deferred out of the hydration task (prompt 66 7.10), then find-in-page
    // can open it.
    await waitFor(() =>
      expect(closed).toHaveAttribute("hidden", "until-found"),
    );
  });

  it("expands and collapses every step", () => {
    guestDone([]);
    render(tree());
    fireEvent.click(screen.getByRole("button", { name: /timeline.expandAll/ }));
    expect(header(/^First child/)).toHaveAttribute("aria-expanded", "true");
    expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(
      screen.getByRole("button", { name: /timeline.collapseAll/ }),
    );
    expect(header(/^First child/)).toHaveAttribute("aria-expanded", "false");
    expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "false");
  });

  it("starts, continues to the next unfinished step and offers a review when all are done", async () => {
    guestDone([]);
    const view = render(tree());
    expect(
      screen.getByRole("button", { name: /timeline.start/ }),
    ).toHaveTextContent("First child");
    view.unmount();

    guestDone([NODE, CHILD]);
    const next = render(tree());
    const go = screen.getByRole("button", { name: /timeline.continue/ });
    expect(go).toHaveTextContent("Second child");
    fireEvent.click(header(/^Second child/));
    expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(go);
    expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "true");
    await waitFor(() =>
      expect(document.activeElement).toBe(header(/^Second child/)),
    );
    next.unmount();

    guestDone([CHILD, SECOND_CHILD]);
    render(tree());
    expect(
      screen.getByRole("button", { name: /timeline.review/ }),
    ).toBeVisible();
  });

  it("marks a guest step done, announces it once, moves to the next step and undoes", async () => {
    guestDone([]);
    const { container, rerender } = render(tree());
    expect(header(/^First child/)).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(
      screen.getByRole("button", { name: /markDoneNamed First child/ }),
    );
    expect(mocks.writeGuest).toHaveBeenCalledWith(
      expect.objectContaining({
        progress: [{ roadmapId: TARGET, completedNodeIds: [CHILD] }],
      }),
    );
    const live = container.querySelectorAll("[data-progress-announcer]");
    expect(live).toHaveLength(1);
    expect(live[0]).toHaveAttribute("aria-live", "polite");
    expect(live[0]).toHaveTextContent("announceDone First child 1 2");
    await waitFor(() =>
      expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "true"),
    );
    expect(header(/^First child/)).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(header(/^Second child/));

    // The guest-state mock does not store writes; hand back what was saved.
    guestDone([CHILD]);
    rerender(tree());
    fireEvent.click(header(/^First child/));
    fireEvent.click(
      screen.getByRole("button", { name: /markNotDoneNamed First child/ }),
    );
    expect(live[0]).toHaveTextContent("announceNotDone First child 0 2");
    // Undo never collapses or moves anything.
    expect(header(/^First child/)).toHaveAttribute("aria-expanded", "true");
  });

  it("lists every step in the nav, grouped, with the active one marked and a status for screen readers", () => {
    guestDone([CHILD]);
    render(tree());
    const links = Array.from(
      document.querySelectorAll<HTMLAnchorElement>("[data-step-link]"),
    );
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#step-1-first-child",
      "#step-2-second-child",
    ]);
    expect(links[0]).toHaveAttribute("aria-current", "location");
    expect(links[0]).toHaveTextContent("status.done");
    expect(screen.getByText("First")).toBeVisible();
    expect(screen.getByText("Second")).toBeVisible();
  });

  it("opens a step from its anchor and from the legacy node anchor", async () => {
    guestDone([]);
    window.history.replaceState(null, "", "/en/roadmaps/x#step-2-second-child");
    const view = render(tree());
    await waitFor(() =>
      expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "true"),
    );
    view.unmount();
    window.history.replaceState(
      null,
      "",
      `/en/roadmaps/x#roadmap-node-${SECOND_CHILD}`,
    );
    render(tree());
    await waitFor(() =>
      expect(header(/^Second child/)).toHaveAttribute("aria-expanded", "true"),
    );
  });
});
