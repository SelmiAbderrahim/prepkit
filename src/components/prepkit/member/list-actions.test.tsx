import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deleteSession: vi.fn(),
  toggleFavorite: vi.fn(),
}));

vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({
    interview: { delete: { mutate: mocks.deleteSession } },
    roadmaps: { toggleFavorite: { mutate: mocks.toggleFavorite } },
  }),
  memberErrorCode: (error: unknown) =>
    (error as { data?: { code?: string } } | null)?.data?.code ?? null,
}));

import { DeleteSessionButton, RemoveSavedButton } from "./list-actions";

/**
 * Prompt 58 regression (D39 from prompts 35/43, D40 from prompt 37). The
 * policies say a member can delete one practice session, and the saved list
 * could not drop an item that is no longer listed. Neither had a control.
 */

const SESSION = "58000000-0000-4000-8000-000000000001";
const deleteLabels = {
  action: "Delete session",
  confirm: "Delete this session?",
  confirmAction: "Delete permanently",
  pending: "Deleting",
  cancel: "Cancel",
  offline: "Offline",
  failed: "Failed",
};
const removeLabels = {
  action: "Remove",
  pending: "Removing",
  offline: "Offline",
  failed: "Failed",
};

function trpcError(code: string) {
  return Object.assign(new Error("server-safe"), { data: { code } });
}

/** jsdom reports `location.reload()` as an unimplemented navigation. */
// Prompt 70 P2-3: the list reloads once Undo's window closes; no wait here.
vi.mock("@/lib/prepkit/undo", () => ({ UNDO_MS: 0 }));

function reloads(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.calls.filter((call) =>
    String((call[0] as { message?: string })?.message ?? call[0]).includes(
      "navigation",
    ),
  ).length;
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("delete one practice session", () => {
  function mount() {
    return render(
      <>
        <span id="row">Finished · Jan 1</span>
        <DeleteSessionButton
          sessionId={SESSION}
          describedBy="row"
          labels={deleteLabels}
        />
      </>,
    );
  }

  it("asks before deleting and gives focus back on cancel", () => {
    mount();
    const trigger = screen.getByRole("button", { name: "Delete session" });
    expect(trigger).toHaveAccessibleDescription("Finished · Jan 1");
    fireEvent.click(trigger);
    expect(screen.getByText("Delete this session?")).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(mocks.deleteSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Delete this session?")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Delete session" }),
    ).toHaveFocus();
    expect(mocks.deleteSession).not.toHaveBeenCalled();
  });

  it("deletes the member's session once and reads the page again", async () => {
    let finish!: (value: { deleted: true }) => void;
    mocks.deleteSession.mockReturnValue(
      new Promise((done) => {
        finish = done;
      }),
    );
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete session" }));
    const confirm = screen.getByRole("button", { name: "Delete permanently" });
    expect(confirm).toHaveAccessibleDescription("Finished · Jan 1");
    fireEvent.click(confirm);
    const pending = await screen.findByRole("button", { name: "Deleting" });
    expect(pending).toBeDisabled();
    expect(pending).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    fireEvent.click(pending);
    expect(mocks.deleteSession).toHaveBeenCalledOnce();
    expect(mocks.deleteSession).toHaveBeenCalledWith({ sessionId: SESSION });
    expect(reloads(consoleError)).toBe(0);
    finish({ deleted: true });
    await waitFor(() => expect(reloads(consoleError)).toBe(1));
    // The controls stay locked until the reloaded page replaces them.
    expect(screen.getByRole("button", { name: "Deleting" })).toBeDisabled();
  });

  it.each([
    [trpcError("INTERNAL_SERVER_ERROR"), "Failed"],
    [new Error("network"), "Offline"],
  ])(
    "keeps the session and allows a retry after a failure",
    async (error, text) => {
      mocks.deleteSession
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ deleted: true });
      mount();
      fireEvent.click(screen.getByRole("button", { name: "Delete session" }));
      fireEvent.click(
        screen.getByRole("button", { name: "Delete permanently" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(reloads(consoleError)).toBe(0);
      fireEvent.click(
        screen.getByRole("button", { name: "Delete permanently" }),
      );
      await waitFor(() => expect(reloads(consoleError)).toBe(1));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(mocks.deleteSession).toHaveBeenCalledTimes(2);
    },
  );

  it("clears a failure message when the member cancels", async () => {
    mocks.deleteSession.mockRejectedValueOnce(trpcError("TOO_MANY_REQUESTS"));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete session" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete permanently" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete session" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("remove one saved item", () => {
  function mount() {
    return render(
      <>
        <span id="item">This item is no longer listed</span>
        <RemoveSavedButton
          targetType="roadmap"
          targetId="58000000-0000-4000-8000-000000000002"
          describedBy="item"
          labels={removeLabels}
        />
      </>,
    );
  }

  it("unsaves the item once and reads the page again", async () => {
    let finish!: (value: { favorite: false }) => void;
    mocks.toggleFavorite.mockReturnValue(
      new Promise((done) => {
        finish = done;
      }),
    );
    mount();
    const button = screen.getByRole("button", { name: "Remove" });
    expect(button).toHaveAccessibleDescription("This item is no longer listed");
    fireEvent.click(button);
    const pending = await screen.findByRole("button", { name: "Removing" });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(mocks.toggleFavorite).toHaveBeenCalledOnce();
    expect(mocks.toggleFavorite).toHaveBeenCalledWith({
      targetType: "roadmap",
      targetId: "58000000-0000-4000-8000-000000000002",
      favorite: false,
    });
    finish({ favorite: false });
    await waitFor(() => expect(reloads(consoleError)).toBe(1));
  });

  it("offers Undo, which saves the item again (prompt 70 P2-3)", async () => {
    mocks.toggleFavorite
      .mockResolvedValueOnce({ favorite: false })
      .mockResolvedValueOnce({ favorite: true });
    render(
      <RemoveSavedButton
        targetType="roadmap"
        targetId="58000000-0000-4000-8000-000000000002"
        describedBy="item"
        labels={{ ...removeLabels, removed: "Removed", undo: "Undo" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    const undo = await screen.findByRole("button", { name: /Undo/ });
    fireEvent.click(undo);
    await waitFor(() =>
      expect(mocks.toggleFavorite).toHaveBeenLastCalledWith({
        targetType: "roadmap",
        targetId: "58000000-0000-4000-8000-000000000002",
        favorite: true,
      }),
    );
  });

  it.each([
    [trpcError("NOT_FOUND"), "Failed"],
    [new Error("network"), "Offline"],
  ])(
    "keeps the item and allows a retry after a failure",
    async (error, text) => {
      mocks.toggleFavorite
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ favorite: false });
      mount();
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(reloads(consoleError)).toBe(0);
      const retry = screen.getByRole("button", { name: "Remove" });
      expect(retry).toBeEnabled();
      fireEvent.click(retry);
      await waitFor(() => expect(reloads(consoleError)).toBe(1));
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );
});
