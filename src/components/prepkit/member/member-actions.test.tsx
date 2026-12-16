import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { type AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import React from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "../../../../messages/ar.json";
import en from "../../../../messages/en.json";

const mocks = vi.hoisted(() => ({
  updateProfile: vi.fn(),
  updatePreferences: vi.fn(),
  exportData: vi.fn(),
  deleteAccount: vi.fn(),
}));

vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({
    account: {
      updateProfile: { mutate: mocks.updateProfile },
      updatePreferences: { mutate: mocks.updatePreferences },
      exportData: { mutate: mocks.exportData },
      deleteAccount: { mutate: mocks.deleteAccount },
    },
  }),
  memberErrorCode: (error: unknown) =>
    (error as { data?: { code?: string } } | null)?.data?.code ?? null,
  memberRequestId: () => "request-38-fixed",
}));
vi.mock("@/components/prepkit/button", () => ({
  PkButton: React.forwardRef<
    HTMLButtonElement,
    React.ButtonHTMLAttributes<HTMLButtonElement>
  >(({ children, ...props }, ref) => (
    <button ref={ref} {...props}>
      {children}
    </button>
  )),
}));

import { DeleteAccountDialog, ExportDataButton } from "./privacy-actions";
import { SettingsForm } from "./settings-forms";

const save = {
  save: "Save",
  saving: "Saving",
  saved: "Saved",
  offline: "Offline",
  failed: "Failed",
};

function trpcError(code: string, message = "server-safe") {
  return Object.assign(new Error(message), { data: { code } });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateProfile.mockResolvedValue({ name: "Saved name" });
  mocks.updatePreferences.mockResolvedValue({ locale: null });
});

const settingsLabels = {
  ...save,
  accountHeading: "Account",
  preferencesHeading: "Preferences",
  name: "Name",
  nameHint: "Hint",
  language: "Language",
  languageHint: "Language hint",
  languageUnset: "Browser",
  emailsLegend: "Emails",
  emailsHint: "Sign-in links are always sent.",
  newsletter: "Newsletter",
  newsletterHint: "Optional",
  submissionEmails: "Reviews",
  noChanges: "Nothing to save yet.",
};
const preferences = {
  locale: null,
  newsletterOptIn: false,
  newsletterConsentAt: null,
  submissionEmails: true,
};

function renderSettings(
  overrides: Partial<React.ComponentProps<typeof SettingsForm>> = {},
  locale: "en" | "ar" = "en",
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={(locale === "ar" ? ar : en) as unknown as AbstractIntlMessages}
    >
      <div dir={locale === "ar" ? "rtl" : "ltr"}>
        <SettingsForm
          locale={locale}
          initialName="Old"
          initial={preferences}
          localeOptions={[
            { value: "en", label: "English", dir: "ltr" },
            { value: "ar", label: "Arabic", dir: "rtl" },
          ]}
          labels={settingsLabels}
          {...overrides}
        />
      </div>
    </NextIntlClientProvider>,
  );
}
const saveButton = () => screen.getByRole("button", { name: "Save" });
const submitSettings = () =>
  fireEvent.submit(document.querySelector("form[data-settings-form]")!);

describe("settings form (one Save, prompt 62 P2-6)", () => {
  it("keeps Save disabled until something changes, with the reason shown", () => {
    renderSettings();
    expect(document.querySelectorAll("form")).toHaveLength(1);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText("Nothing to save yet.")).toBeVisible();
    expect(saveButton().getAttribute("aria-describedby")).toMatch(/unchanged/);
    submitSettings();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    expect(mocks.updatePreferences).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "New" },
    });
    expect(saveButton()).toBeEnabled();
    // The reserved line stays in place, empty.
    expect(document.querySelector("[id$='-unchanged']")).toHaveTextContent("");
    // Changing it back is not a change.
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Old" },
    });
    expect(saveButton()).toBeDisabled();
  });

  it("keeps what was typed before hydration and lets it be saved", async () => {
    const tree = (
      <NextIntlClientProvider
        locale="en"
        messages={en as unknown as AbstractIntlMessages}
      >
        <SettingsForm
          locale="en"
          initialName="Old"
          initial={preferences}
          localeOptions={[{ value: "en", label: "English", dir: "ltr" }]}
          labels={settingsLabels}
        />
      </NextIntlClientProvider>
    );
    const container = document.createElement("div");
    container.innerHTML = renderToString(tree);
    document.body.append(container);
    // Typed into the server HTML before React attached.
    (container.querySelector("input[name=name]") as HTMLInputElement).value =
      "Typed early";
    await act(async () => {
      hydrateRoot(container, tree);
    });
    expect(screen.getByLabelText("Name")).toHaveValue("Typed early");
    expect(saveButton()).toBeEnabled();
    submitSettings();
    await waitFor(() =>
      expect(mocks.updateProfile).toHaveBeenCalledWith({
        name: "Typed early",
        requestId: "request-38-fixed",
      }),
    );
    container.remove();
  });

  it("moves the always-sent email note to the group", () => {
    renderSettings();
    const group = screen.getByRole("group", { name: "Emails" });
    const hint = document.getElementById(
      group.getAttribute("aria-describedby") ?? "",
    );
    expect(hint).toHaveTextContent("Sign-in links are always sent.");
    expect(
      screen.getByLabelText("Reviews").getAttribute("aria-describedby"),
    ).toBeNull();
    expect(
      screen.getByLabelText(/^Newsletter/).getAttribute("aria-describedby"),
    ).toMatch(/hint/);
  });

  it("saves only what changed and reports it in the status slot", async () => {
    renderSettings();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "New" },
    });
    submitSettings();
    await waitFor(() =>
      expect(
        document.querySelector("[data-pk-status-slot] [role=status]"),
      ).toHaveTextContent("Saved"),
    );
    expect(mocks.updateProfile).toHaveBeenCalledWith({
      name: "New",
      requestId: "request-38-fixed",
    });
    expect(mocks.updatePreferences).not.toHaveBeenCalled();
    // The server's value becomes the new baseline.
    expect(screen.getByLabelText("Name")).toHaveValue("Saved name");
    expect(saveButton()).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/^Newsletter/));
    fireEvent.click(screen.getByLabelText("Reviews"));
    document.cookie = "NEXT_LOCALE=fr; Path=/";
    submitSettings();
    await waitFor(() => expect(mocks.updatePreferences).toHaveBeenCalled());
    expect(mocks.updateProfile).toHaveBeenCalledTimes(1);
    expect(mocks.updatePreferences).toHaveBeenCalledWith({
      locale: null,
      newsletterOptIn: true,
      submissionEmails: false,
      requestId: "request-38-fixed",
    });
    // "No preference" clears this device's stored choice too (P1-1).
    await waitFor(() => expect(document.cookie).not.toContain("NEXT_LOCALE="));
  });

  it("ignores a second submission while saving", async () => {
    const pending = deferred<{ name: string }>();
    mocks.updateProfile.mockReturnValueOnce(pending.promise);
    renderSettings();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "New" },
    });
    submitSettings();
    submitSettings();
    expect(mocks.updateProfile).toHaveBeenCalledTimes(1);
    pending.resolve({ name: "New" });
    await waitFor(() =>
      expect(
        document.querySelector("[data-pk-status-slot] [role=status]"),
      ).toHaveTextContent("Saved"),
    );
  });

  it("reports validation, network and generic failures as alerts", async () => {
    renderSettings();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "New" },
    });
    for (const [error, text] of [
      [trpcError("BAD_REQUEST", "Bad name"), "Bad name"],
      [new Error("offline"), "Offline"],
      [trpcError("CONFLICT"), "Failed"],
    ] as const) {
      mocks.updateProfile.mockRejectedValueOnce(error);
      submitSettings();
      await waitFor(() =>
        expect(
          document.querySelector("[data-pk-status-slot] [role=alert]"),
        ).toHaveTextContent(text),
      );
    }
  });

  it("switches language after saving and keeps the cookie in step", async () => {
    mocks.updatePreferences.mockResolvedValueOnce({ locale: "ar" });
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...original, assign },
    });
    try {
      renderSettings();
      fireEvent.change(screen.getByLabelText("Language"), {
        target: { value: "bad" },
      });
      expect(screen.getByLabelText("Language")).toHaveValue("");
      fireEvent.change(screen.getByLabelText("Language"), {
        target: { value: "ar" },
      });
      submitSettings();
      await waitFor(() => expect(document.cookie).toContain("NEXT_LOCALE=ar"));
      expect(assign).toHaveBeenCalledWith(
        "/ar/member/settings?saved=preferences",
      );
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: original,
      });
    }
  });

  it("renders the Arabic form with its own status copy", async () => {
    renderSettings({ locale: "ar" }, "ar");
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "اسم" },
    });
    const pending = deferred<{ name: string }>();
    mocks.updateProfile.mockReturnValueOnce(pending.promise);
    submitSettings();
    expect(
      document.querySelector("[data-pk-status-slot] [role=status]"),
    ).toHaveTextContent(ar.prepkit.ui.status.saving);
    pending.resolve({ name: "اسم" });
    await waitFor(() => expect(saveButton()).toBeDisabled());
  });
});

describe("privacy client leaves", () => {
  it("ignores a second export request while the first is pending", async () => {
    const pendingExport = deferred<{ format: string }>();
    mocks.exportData.mockReturnValueOnce(pendingExport.promise);
    render(
      <ExportDataButton
        fileName="export.json"
        labels={{
          action: "Export",
          pending: "Exporting",
          done: "Done",
          offline: "Offline",
          failed: "Failed",
        }}
      />,
    );
    const button = screen.getByRole("button", { name: "Export" });
    act(() => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await screen.findByRole("button", { name: "Exporting" });
    expect(mocks.exportData).toHaveBeenCalledTimes(1);
    pendingExport.resolve({ format: "prepkit-account-export" });
    await act(async () => Promise.resolve());
  });

  it("downloads the shaped export and reports a server error", async () => {
    const create = vi.fn(() => "blob:fixture");
    const revoke = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: create,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revoke,
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    mocks.exportData.mockResolvedValueOnce({
      format: "prepkit-account-export",
      providerKey: undefined,
    });
    render(
      <ExportDataButton
        fileName="export.json"
        labels={{
          action: "Export",
          pending: "Exporting",
          done: "Done",
          offline: "Offline",
          failed: "Failed",
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(await screen.findByText("Done")).toBeVisible();
    expect(create).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:fixture"));
    mocks.exportData.mockRejectedValueOnce(
      trpcError("BAD_REQUEST", "Export denied"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Export denied");

    mocks.exportData.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Offline");

    mocks.exportData.mockRejectedValueOnce(trpcError("INTERNAL_SERVER_ERROR"));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed");
  });

  it("requires an email match, focuses cancel, and surfaces deletion refusal", async () => {
    mocks.deleteAccount.mockRejectedValueOnce(
      trpcError("CONFLICT", "Cancel first"),
    );
    render(
      <DeleteAccountDialog
        email="member@example.test"
        afterDeleteHref="/en/search"
        labels={{
          trigger: "Delete",
          title: "Delete account",
          body: "Permanent",
          confirmField: "Email",
          confirmHint: "Type it",
          mismatch: "Mismatch",
          confirm: "Confirm",
          pending: "Deleting",
          cancel: "Cancel",
          offline: "Offline",
          failed: "Failed",
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alertdialog")).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "MEMBER@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cancel first");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("reports a forced mismatch and clears device state after deletion", async () => {
    window.sessionStorage.setItem("prepkit-draft", "fixture");
    window.localStorage.setItem("prepkit-state", "fixture");
    window.localStorage.setItem("other-state", "keep");
    const blockedStorage = vi
      .spyOn(Storage.prototype, "key")
      .mockImplementationOnce(() => {
        throw new Error("storage blocked");
      });
    mocks.deleteAccount.mockResolvedValueOnce({ deleted: true });
    render(
      <DeleteAccountDialog
        email="member@example.test"
        afterDeleteHref="/en/search"
        labels={{
          trigger: "Delete",
          title: "Delete account",
          body: "Permanent",
          confirmField: "Email",
          confirmHint: "Type it",
          mismatch: "Mismatch",
          confirm: "Confirm",
          pending: "Deleting",
          cancel: "Cancel",
          offline: "Offline",
          failed: "Failed",
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const form = screen
      .getByRole("button", { name: "Confirm" })
      .closest("form")!;
    fireEvent.submit(form);
    expect(await screen.findByRole("alert")).toHaveTextContent("Mismatch");
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "member@example.test" },
    });
    fireEvent.submit(form);
    await waitFor(() =>
      expect(window.localStorage.getItem("prepkit-state")).toBeNull(),
    );
    expect(window.sessionStorage.getItem("prepkit-draft")).toBe("fixture");
    expect(window.localStorage.getItem("other-state")).toBe("keep");
    blockedStorage.mockRestore();
  });

  it("does not close or submit the deletion dialog twice while pending", async () => {
    const deletion = deferred<{ deleted: true }>();
    mocks.deleteAccount.mockReturnValueOnce(deletion.promise);
    render(
      <DeleteAccountDialog
        email="member@example.test"
        afterDeleteHref="/en/search"
        labels={{
          trigger: "Delete",
          title: "Delete account",
          body: "Permanent",
          confirmField: "Email",
          confirmHint: "Type it",
          mismatch: "Mismatch",
          confirm: "Confirm",
          pending: "Deleting",
          cancel: "Cancel",
          offline: "Offline",
          failed: "Failed",
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "member@example.test" },
    });
    const form = screen
      .getByRole("button", { name: "Confirm" })
      .closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeVisible();
    expect(mocks.deleteAccount).toHaveBeenCalledTimes(1);
    deletion.resolve({ deleted: true });
    await act(async () => Promise.resolve());
  });
});
