import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  subscribe,
  confirm,
  manage,
  updatePreferences,
  unsubscribe,
  verifyBadge,
  memberErrorCode,
  fragmentToken,
} = vi.hoisted(() => ({
  subscribe: vi.fn(),
  confirm: vi.fn(),
  manage: vi.fn(),
  updatePreferences: vi.fn(),
  unsubscribe: vi.fn(),
  verifyBadge: vi.fn(),
  memberErrorCode: vi.fn((error: unknown) =>
    error instanceof Error ? error.message || null : null,
  ),
  fragmentToken: vi.fn<() => string | null | undefined>(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
  useFormatter: () => ({ dateTime: () => "Sep 29, 2026" }),
}));
vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({
    growth: {
      subscribe: { mutate: subscribe },
      confirm: { mutate: confirm },
      manage: { query: manage },
      updatePreferences: { mutate: updatePreferences },
      unsubscribe: { mutate: unsubscribe },
    },
    submissions: { verifyBadge: { mutate: verifyBadge } },
  }),
  memberErrorCode,
}));
vi.mock("./use-fragment-token", () => ({ useFragmentToken: fragmentToken }));

import { BadgeInstaller } from "./badge-installer";
import { NewsletterConfirm } from "./newsletter-confirm";
import { NewsletterPreferences } from "./newsletter-preferences";
import {
  NewsletterSignup,
  type NewsletterSignupLabels,
} from "./newsletter-signup";

const labels = Object.fromEntries(
  [
    "title",
    "intro",
    "optional",
    "emailRequired",
    "emailLabel",
    "consent",
    "privacyLink",
    "submit",
    "submitting",
    "retry",
    "successTitle",
    "successBody",
    "invalidEmail",
    "consentRequired",
    "rateLimited",
    "offline",
    "failed",
  ].map((key) => [key, key]),
) as NewsletterSignupLabels;

function newsletter(compact = false) {
  return render(
    <NewsletterSignup
      locale="ar"
      surface="newsletter_page"
      privacyHref="/ar/legal/privacy"
      labels={labels}
      compact={compact}
    />,
  );
}

async function validNewsletterInput() {
  fireEvent.change(screen.getByLabelText("emailLabel"), {
    target: { value: "  person@example.invalid  " },
  });
  fireEvent.click(screen.getByLabelText("consent"));
}

beforeEach(() => {
  vi.clearAllMocks();
  fragmentToken.mockReturnValue("synthetic-fragment-token-long-enough");
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

describe("newsletter signup", () => {
  it("renders full and compact copy with consent initially unticked", () => {
    const view = newsletter();
    expect(screen.getByText("intro")).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("link", { name: "privacyLink" })).toHaveAttribute(
      "href",
      "/ar/legal/privacy",
    );
    view.unmount();
    newsletter(true);
    expect(screen.queryByText("intro")).not.toBeInTheDocument();
  });

  it("keeps input while reporting email and consent validation", async () => {
    newsletter();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    // An empty submit is never silent: its own message, and focus moves to
    // the field.
    expect(screen.getByText("emailRequired")).toBeInTheDocument();
    expect(screen.getByLabelText("emailLabel")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("emailLabel"), {
      target: { value: "not-an-email" },
    });
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(screen.getByText("invalidEmail")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("emailLabel"), {
      target: { value: "person@example.invalid" },
    });
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(screen.getByText("consentRequired")).toBeInTheDocument();
    expect(screen.getByLabelText("emailLabel")).toHaveValue(
      "person@example.invalid",
    );
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("fails locally while offline", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    newsletter();
    await validNewsletterInput();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(screen.getByRole("alert")).toHaveTextContent("offline");
  });

  it("subscribes with normalized input and shows enumeration-safe success", async () => {
    subscribe.mockResolvedValue({ status: "check_inbox" });
    newsletter();
    await validNewsletterInput();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText("successTitle")).toBeInTheDocument();
    expect(subscribe).toHaveBeenCalledWith({
      email: "person@example.invalid",
      locale: "ar",
      surface: "newsletter_page",
      consent: true,
    });
  });

  it("ignores a repeated form submission while the first send is pending", async () => {
    let resolve!: (value: { status: "check_inbox" }) => void;
    subscribe.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    newsletter();
    await validNewsletterInput();
    const form = screen
      .getByRole("button", { name: "submit" })
      .closest("form")!;
    fireEvent.submit(form);
    expect(
      await screen.findByRole("button", { name: "submitting" }),
    ).toBeDisabled();
    fireEvent.submit(form);
    expect(subscribe).toHaveBeenCalledOnce();
    resolve({ status: "check_inbox" });
    expect(await screen.findByText("successTitle")).toBeInTheDocument();
  });

  it.each([
    ["TOO_MANY_REQUESTS", "rateLimited"],
    ["BAD_REQUEST", "invalidEmail"],
    ["", "offline"],
    ["INTERNAL_SERVER_ERROR", "failed"],
  ])("maps %j safely to %s", async (code, message) => {
    subscribe.mockRejectedValue(new Error(code));
    newsletter();
    await validNewsletterInput();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole("button")).toHaveTextContent(
      message === "invalidEmail" ? "submit" : "retry",
    );
  });
});

describe("newsletter confirmation", () => {
  it("renders loading and missing-token states without confirming on load", () => {
    fragmentToken.mockReturnValue(undefined);
    const view = render(<NewsletterConfirm locale="en" />);
    expect(screen.getByRole("status")).toHaveTextContent("confirming");
    view.unmount();
    fragmentToken.mockReturnValue(null);
    render(<NewsletterConfirm locale="ar" />);
    expect(screen.getByText("missingToken")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "signupAgain" })).toHaveAttribute(
      "href",
      "/ar/newsletter",
    );
    expect(confirm).not.toHaveBeenCalled();
  });

  it("confirms only after a button press and exposes the manage token in a fragment", async () => {
    confirm.mockResolvedValue({ manageToken: "synthetic-manage-token" });
    render(<NewsletterConfirm locale="en" />);
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "button" }));
    expect(await screen.findByText("successTitle")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "manage" })).toHaveAttribute(
      "href",
      "/en/newsletter/preferences#token=synthetic-manage-token",
    );
  });

  it("keeps confirmation useful if an upstream response omits a manage token", async () => {
    confirm.mockResolvedValue({ manageToken: "" });
    render(<NewsletterConfirm locale="en" />);
    fireEvent.click(screen.getByRole("button", { name: "button" }));
    expect(await screen.findByText("successTitle")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "manage" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "browse" })).toBeInTheDocument();
  });

  it.each([
    ["NOT_FOUND", "invalidBody"],
    ["", "offline"],
    ["INTERNAL_SERVER_ERROR", "failed"],
  ])("maps confirmation error %j", async (code, text) => {
    confirm.mockRejectedValue(new Error(code));
    render(<NewsletterConfirm locale="en" />);
    fireEvent.click(screen.getByRole("button", { name: "button" }));
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe("newsletter preferences and one-click unsubscribe", () => {
  it("loads, changes frequency, saves, and unsubscribes", async () => {
    manage.mockResolvedValue({
      status: "confirmed",
      frequency: "weekly",
      maskedEmail: "p***n@example.invalid",
    });
    updatePreferences.mockResolvedValue({
      status: "confirmed",
      frequency: "monthly",
      maskedEmail: "p***n@example.invalid",
    });
    unsubscribe.mockResolvedValue({ status: "unsubscribed" });
    render(<NewsletterPreferences locale="en" />);
    expect(await screen.findByText(/address/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("monthly"));
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(await screen.findByRole("status")).toHaveTextContent("saved");
    expect(updatePreferences).toHaveBeenCalledWith({
      token: "synthetic-fragment-token-long-enough",
      frequency: "monthly",
    });
    fireEvent.click(screen.getByRole("button", { name: "unsubscribe" }));
    expect(
      // A loaded host under coverage instrumentation can exceed the 1 s default.
      await screen.findByText("unsubscribedTitle", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });

  it("shows missing and invalid token states", async () => {
    fragmentToken.mockReturnValue(null);
    const view = render(<NewsletterPreferences locale="ar" />);
    expect(screen.getByText("invalidBody")).toBeInTheDocument();
    view.unmount();
    fragmentToken.mockReturnValue("synthetic-fragment-token-long-enough");
    manage.mockRejectedValue(new Error("NOT_FOUND"));
    render(<NewsletterPreferences locale="en" />);
    expect(await screen.findByText("invalidBody")).toBeInTheDocument();
  });

  it("renders the fragment-loading state before reading preferences", () => {
    fragmentToken.mockReturnValue(undefined);
    render(<NewsletterPreferences locale="en" />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    expect(manage).not.toHaveBeenCalled();
  });

  it.each([
    ["", "offline"],
    ["TOO_MANY_REQUESTS", "rateLimited"],
    ["INTERNAL_SERVER_ERROR", "failed"],
  ])("renders and retries a load problem %j", async (code, text) => {
    manage.mockRejectedValueOnce(new Error(code)).mockResolvedValue({
      status: "pending",
      frequency: "weekly",
      maskedEmail: null,
    });
    render(<NewsletterPreferences locale="en" />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    expect(await screen.findByText("statusPending")).toBeInTheDocument();
  });

  it("runs auto-unsubscribe once and keeps a manual recovery button", async () => {
    unsubscribe.mockRejectedValueOnce(new Error("TOO_MANY_REQUESTS"));
    render(<NewsletterPreferences locale="en" autoUnsubscribe />);
    expect(await screen.findByRole("alert")).toHaveTextContent("rateLimited");
    unsubscribe.mockResolvedValue({ status: "unsubscribed" });
    fireEvent.click(screen.getByRole("button", { name: "button" }));
    expect(
      // A loaded host under coverage instrumentation can exceed the 1 s default.
      await screen.findByText("unsubscribedTitle", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });

  it.each([
    [updatePreferences, "NOT_FOUND", "invalidBody"],
    [updatePreferences, "", "offline"],
    [unsubscribe, "INTERNAL_SERVER_ERROR", "failed"],
  ])(
    "maps mutation failures without losing state %#",
    async (operation, code, text) => {
      manage.mockResolvedValue({
        status: "confirmed",
        frequency: "weekly",
        maskedEmail: null,
      });
      operation.mockRejectedValue(new Error(code));
      render(<NewsletterPreferences locale="en" />);
      await screen.findByText("statusConfirmed");
      fireEvent.click(
        screen.getByRole("button", {
          name: operation === updatePreferences ? "save" : "unsubscribe",
        }),
      );
      expect(await screen.findByText(text)).toBeInTheDocument();
    },
  );

  it("maps an invalid unsubscribe token to the terminal recovery state", async () => {
    manage.mockResolvedValue({
      status: "confirmed",
      frequency: "weekly",
      maskedEmail: null,
    });
    unsubscribe.mockRejectedValue(new Error("NOT_FOUND"));
    render(<NewsletterPreferences locale="en" />);
    await screen.findByText("statusConfirmed");
    fireEvent.click(screen.getByRole("button", { name: "unsubscribe" }));
    expect(await screen.findByText("invalidBody")).toBeInTheDocument();
  });

  it("ignores a repeated save while the first mutation is pending", async () => {
    manage.mockResolvedValue({
      status: "confirmed",
      frequency: "weekly",
      maskedEmail: null,
    });
    let resolve!: (value: {
      status: "confirmed";
      frequency: "weekly";
      maskedEmail: null;
    }) => void;
    updatePreferences.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<NewsletterPreferences locale="en" />);
    await screen.findByText("statusConfirmed");
    const form = screen.getByRole("button", { name: "save" }).closest("form")!;
    fireEvent.submit(form);
    expect(
      await screen.findByRole("button", { name: "saving" }),
    ).toBeDisabled();
    fireEvent.submit(form);
    expect(updatePreferences).toHaveBeenCalledOnce();
    resolve({ status: "confirmed", frequency: "weekly", maskedEmail: null });
    expect(await screen.findByRole("status")).toHaveTextContent("saved");
  });

  it("ignores another confirmation while one is pending", async () => {
    let resolve!: (value: { manageToken: string }) => void;
    confirm.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(<NewsletterConfirm locale="en" />);
    fireEvent.click(screen.getByRole("button", { name: "button" }));
    const button = await screen.findByRole("button", { name: "confirming" });
    (button as HTMLButtonElement).disabled = false;
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledOnce();
    resolve({ manageToken: "synthetic-manage-token" });
    expect(await screen.findByText("successTitle")).toBeInTheDocument();
  });
});

describe("do-follow badge installer", () => {
  it("renders light/dark snippets and copies them", async () => {
    render(
      <BadgeInstaller
        locale="ar"
        appUrl="https://prep.example.invalid///"
        slug="synthetic-listing"
        statusToken="synthetic-status-token"
        verifiedAt={null}
      />,
    );
    const snippets = screen.getAllByRole("textbox") as HTMLTextAreaElement[];
    expect(snippets).toHaveLength(2);
    expect(snippets[0]?.value).toContain(
      'href="https://prep.example.invalid/ar/listings/synthetic-listing"',
    );
    expect(snippets[0]?.value).not.toContain("nofollow");
    fireEvent.focus(snippets[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "copy" })[0]!);
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalled(),
    );
  });

  it("reports clipboard refusal", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(
      new Error("denied"),
    );
    render(
      <BadgeInstaller
        locale="en"
        appUrl="https://example.invalid"
        slug="one"
        statusToken="token"
        verifiedAt={null}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "copy" })[0]!);
    expect(await screen.findByRole("alert")).toHaveTextContent("copyFailed");
  });

  it.each(["passed", "missing"] as const)(
    "renders verifier result %s",
    async (status) => {
      verifyBadge.mockResolvedValue({
        status,
        verifiedAt: status === "passed" ? "2026-09-29T12:00:00.000Z" : null,
      });
      render(
        <BadgeInstaller
          locale="en"
          appUrl="https://example.invalid"
          slug="one"
          statusToken="token"
          verifiedAt={null}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "verify" }));
      expect(
        await screen.findByText(status === "passed" ? /passed/ : "missing"),
      ).toBeInTheDocument();
    },
  );

  it.each([
    ["TOO_MANY_REQUESTS", "rateLimited"],
    ["NOT_FOUND", "unavailable"],
    ["INTERNAL_SERVER_ERROR", "error"],
  ])("maps verifier error %j", async (code, state) => {
    verifyBadge.mockRejectedValue(new Error(code));
    render(
      <BadgeInstaller
        locale="en"
        appUrl="https://example.invalid"
        slug="one"
        statusToken="token"
        verifiedAt={null}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(await screen.findByText(state)).toBeInTheDocument();
  });

  it("shows an existing verification timestamp", () => {
    render(
      <BadgeInstaller
        locale="en"
        appUrl="https://example.invalid"
        slug="one"
        statusToken="token"
        verifiedAt="2026-09-29T12:00:00.000Z"
      />,
    );
    expect(screen.getByText(/Sep 29, 2026/)).toBeInTheDocument();
  });

  it("uses a local timestamp when a passing verifier omits one", async () => {
    verifyBadge.mockResolvedValue({ status: "passed", verifiedAt: null });
    render(
      <BadgeInstaller
        locale="en"
        appUrl="https://example.invalid"
        slug="one"
        statusToken="token"
        verifiedAt={null}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(await screen.findByText(/passed/)).toBeInTheDocument();
  });

  it("ignores a second verifier press while the first is pending", async () => {
    let resolve!: (value: { status: "missing"; verifiedAt: null }) => void;
    verifyBadge.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(
      <BadgeInstaller
        locale="en"
        appUrl="https://example.invalid"
        slug="one"
        statusToken="token"
        verifiedAt={null}
      />,
    );
    const button = screen.getByRole("button", { name: "verify" });
    fireEvent.click(button);
    const checking = await screen.findByRole("button", { name: "verifying" });
    (checking as HTMLButtonElement).disabled = false;
    fireEvent.click(checking);
    expect(verifyBadge).toHaveBeenCalledOnce();
    resolve({ status: "missing", verifiedAt: null });
    expect(await screen.findByText("missing")).toBeInTheDocument();
  });
});
