import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { status, resubmit, verifyGuest, memberErrorCode, fragmentToken } =
  vi.hoisted(() => ({
    status: vi.fn(),
    resubmit: vi.fn(),
    verifyGuest: vi.fn(),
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
    submissions: {
      status: { query: status },
      resubmit: { mutate: resubmit },
      verifyGuest: { mutate: verifyGuest },
    },
  }),
  memberErrorCode,
}));
vi.mock("./use-fragment-token", () => ({ useFragmentToken: fragmentToken }));
vi.mock("./badge-installer", () => ({
  BadgeInstaller: (props: Record<string, unknown>) => (
    <output data-testid="badge-installer">{JSON.stringify(props)}</output>
  ),
}));

import { SubmissionStatusView } from "./submission-status";
import { SAVED_SUBMISSIONS_KEY } from "./submission-storage";

const proposal = {
  title: "Synthetic resource",
  description: "Synthetic description",
  url: "https://resource.example.invalid/path",
  publisherName: "Synthetic publisher",
  type: "resource",
  difficulty: "medium",
  priceModel: "free" as const,
  priceMinor: null,
  currency: null,
  disclosure: null,
  categories: ["algorithms"],
  tags: [],
  roles: [],
  languages: [],
  originalContentConfirmed: true,
};

function result(
  state: "draft" | "pending" | "approved" | "rejected" | "needs_changes",
  overrides: Record<string, unknown> = {},
) {
  return {
    status: state,
    proposal,
    listingKind: "free_with_badge",
    moderatorNotes: null,
    listingSlug: state === "approved" ? "synthetic-resource" : null,
    badgeVerifiedAt: null,
    createdAt: "2026-09-29T12:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  fragmentToken.mockReturnValue("synthetic-private-status-token");
});

describe("private submission status", () => {
  it("renders the hydration and empty-device states without a token", () => {
    fragmentToken.mockReturnValue(undefined);
    const view = render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    view.unmount();
    fragmentToken.mockReturnValue(null);
    render(
      <SubmissionStatusView locale="ar" appUrl="https://example.invalid" />,
    );
    expect(screen.getByText("missingToken")).toBeInTheDocument();
    expect(screen.getByText("savedEmpty")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "submitAnother" })).toHaveAttribute(
      "href",
      "/ar/submit",
    );
    expect(status).not.toHaveBeenCalled();
  });

  it("lists and forgets saved private status links", async () => {
    localStorage.setItem(
      SAVED_SUBMISSIONS_KEY,
      JSON.stringify([
        {
          token: "synthetic-saved-token",
          title: "Saved resource",
          createdAt: "2026-09-29T12:00:00.000Z",
        },
      ]),
    );
    fragmentToken.mockReturnValue(null);
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    expect(
      await screen.findByRole("link", { name: "Saved resource" }),
    ).toHaveAttribute("href", "/en/submit/status#token=synthetic-saved-token");
    expect(screen.getByText(/Sep 29, 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "forget" }));
    expect(screen.getByText("savedEmpty")).toBeInTheDocument();
  });

  it.each([
    ["NOT_FOUND", "notFound", "submitAnother"],
    ["", "offline", "retry"],
    ["INTERNAL_SERVER_ERROR", "failed", "retry"],
  ])("maps a status load failure %j", async (code, title, action) => {
    status
      .mockRejectedValueOnce(new Error(code))
      .mockResolvedValue(result("pending"));
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    expect(await screen.findByText(title)).toBeInTheDocument();
    if (action === "retry") {
      fireEvent.click(screen.getByRole("button", { name: "retry" }));
      expect(await screen.findByText("pending")).toBeInTheDocument();
    }
  });

  it.each(["draft", "pending", "rejected"] as const)(
    "renders the %s state with dated evidence",
    async (stateName) => {
      status.mockResolvedValue(result(stateName));
      render(
        <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
      );
      expect(await screen.findByText(stateName)).toBeInTheDocument();
      expect(screen.getByText("Synthetic resource")).toHaveAttribute(
        "dir",
        "auto",
      );
      expect(screen.getByText(/Sep 29, 2026/)).toBeInTheDocument();
      expect(screen.queryByTestId("badge-installer")).not.toBeInTheDocument();
    },
  );

  it("renders moderator notes, approved listing link, and optional badge", async () => {
    status.mockResolvedValue(
      result("approved", {
        moderatorNotes: "Synthetic moderator note.",
        badgeVerifiedAt: "2026-09-29T12:00:00.000Z",
      }),
    );
    render(
      <SubmissionStatusView locale="ar" appUrl="https://example.invalid/" />,
    );
    expect(await screen.findByText("approved")).toBeInTheDocument();
    expect(screen.getByText("Synthetic moderator note.")).toHaveAttribute(
      "dir",
      "auto",
    );
    expect(screen.getByRole("link", { name: "viewListing" })).toHaveAttribute(
      "href",
      "/ar/listings/synthetic-resource",
    );
    expect(screen.getByTestId("badge-installer")).toHaveTextContent(
      "synthetic-private-status-token",
    );
    expect(screen.getByTestId("badge-installer")).toHaveTextContent(
      "2026-09-29T12:00:00.000Z",
    );
  });

  it("passes a null first-verification date to an approved badge", async () => {
    status.mockResolvedValue(result("approved"));
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    expect(await screen.findByTestId("badge-installer")).toHaveTextContent(
      '"verifiedAt":null',
    );
  });

  it.each([
    [{ listingKind: "other" }, "non-free kind"],
    [{ listingSlug: null }, "missing slug"],
  ])("omits the badge for $label", async (overrides, _label) => {
    status.mockResolvedValue(result("approved", overrides));
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    await screen.findByText("approved");
    expect(screen.queryByTestId("badge-installer")).not.toBeInTheDocument();
  });

  it("edits and resubmits requested changes with trimmed values", async () => {
    status
      .mockResolvedValueOnce(
        result("needs_changes", { moderatorNotes: "Please clarify." }),
      )
      .mockResolvedValueOnce(result("pending"));
    resubmit.mockResolvedValue({ kind: "updated" });
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "edit" }));
    fireEvent.change(screen.getByLabelText("titleLabel"), {
      target: { value: " Updated title " },
    });
    fireEvent.change(screen.getByLabelText("urlLabel"), {
      target: { value: " https://updated.example.invalid " },
    });
    fireEvent.change(screen.getByLabelText("descriptionLabel"), {
      target: { value: " Updated description " },
    });
    fireEvent.change(screen.getByLabelText("publisherLabel"), {
      target: { value: " Updated publisher " },
    });
    // Prompt 58 (D38, from prompt 41): the edited version needs its own
    // attestation; it is never sent on the member's behalf.
    fireEvent.click(screen.getByRole("button", { name: "resubmit" }));
    expect(screen.getByRole("alert")).toHaveTextContent("required");
    expect(screen.getByLabelText("originalLabel")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(resubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("originalLabel"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "resubmit" }));
    expect(await screen.findByText("pending")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("resubmitted");
    expect(resubmit).toHaveBeenCalledWith({
      statusToken: "synthetic-private-status-token",
      proposal: expect.objectContaining({
        url: "https://updated.example.invalid",
        title: "Updated title",
        description: "Updated description",
        publisherName: "Updated publisher",
        originalContentConfirmed: true,
      }),
    });
  });

  it("can cancel editing and reports a duplicate", async () => {
    status.mockResolvedValue(result("needs_changes"));
    resubmit.mockResolvedValue({ kind: "duplicate" });
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "edit" }));
    fireEvent.click(screen.getByRole("button", { name: "cancelEdit" }));
    expect(screen.queryByLabelText("titleLabel")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    fireEvent.click(screen.getByLabelText("originalLabel"));
    fireEvent.click(screen.getByRole("button", { name: "resubmit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "duplicateReview",
    );
  });

  it("ignores a repeated resubmit while the first request is pending", async () => {
    status.mockResolvedValue(result("needs_changes"));
    let resolve!: (value: { kind: "duplicate" }) => void;
    resubmit.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "edit" }));
    const form = screen
      .getByRole("button", { name: "resubmit" })
      .closest("form")!;
    fireEvent.click(screen.getByLabelText("originalLabel"));
    fireEvent.submit(form);
    expect(
      await screen.findByRole("button", { name: "resubmitting" }),
    ).toBeDisabled();
    fireEvent.submit(form);
    expect(resubmit).toHaveBeenCalledOnce();
    resolve({ kind: "duplicate" });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "duplicateReview",
    );
  });

  it.each([
    ["TOO_MANY_REQUESTS", "rateLimited"],
    ["BAD_REQUEST", "errorSummary"],
    ["", "offline"],
    ["INTERNAL_SERVER_ERROR", "failed"],
  ])("maps resubmit failure %j", async (code, message) => {
    status.mockResolvedValue(result("needs_changes"));
    resubmit.mockRejectedValue(new Error(code));
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "edit" }));
    fireEvent.click(screen.getByLabelText("originalLabel"));
    fireEvent.click(screen.getByRole("button", { name: "resubmit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("confirms a draft with the emailed code on the status page", async () => {
    // Prompt 58 (D33, from prompt 41): the draft state told the submitter
    // to enter a code but offered no field.
    status
      .mockResolvedValueOnce(result("draft"))
      .mockResolvedValueOnce(result("pending"));
    verifyGuest.mockResolvedValue({ status: "pending" });
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    expect(await screen.findByText("draft")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "submitAnother" })).toHaveAttribute(
      "href",
      "/en/submit",
    );
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(screen.getByRole("alert")).toHaveTextContent("codeInvalid");
    expect(verifyGuest).not.toHaveBeenCalled();
    const code = "y".repeat(43);
    fireEvent.change(screen.getByLabelText("codeLabel"), {
      target: { value: ` ${code} ` },
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(await screen.findByText("pending")).toBeInTheDocument();
    expect(verifyGuest).toHaveBeenCalledWith({ token: code });
    expect(screen.queryByLabelText("codeLabel")).not.toBeInTheDocument();
  });

  it("ignores a repeated code confirmation while the first is pending", async () => {
    status.mockResolvedValue(result("draft"));
    let reject!: (error: Error) => void;
    verifyGuest.mockReturnValue(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    fireEvent.change(await screen.findByLabelText("codeLabel"), {
      target: { value: "z".repeat(43) },
    });
    const form = screen
      .getByRole("button", { name: "verify" })
      .closest("form")!;
    fireEvent.submit(form);
    expect(
      await screen.findByRole("button", { name: "verifying" }),
    ).toBeDisabled();
    fireEvent.submit(form);
    expect(verifyGuest).toHaveBeenCalledOnce();
    reject(new Error("NOT_FOUND"));
    expect(await screen.findByRole("alert")).toHaveTextContent("codeInvalid");
  });

  it.each([
    ["NOT_FOUND", "codeInvalid"],
    ["BAD_REQUEST", "codeInvalid"],
    ["", "offline"],
    ["INTERNAL_SERVER_ERROR", "failed"],
  ])("maps code confirmation failure %j", async (code, message) => {
    status.mockResolvedValue(result("draft"));
    verifyGuest.mockRejectedValue(new Error(code));
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    fireEvent.change(await screen.findByLabelText("codeLabel"), {
      target: { value: "z".repeat(43) },
    });
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("codeLabel")).toHaveValue("z".repeat(43));
  });

  it("offers a next step after a rejection and none while waiting", async () => {
    status.mockResolvedValueOnce(result("rejected"));
    const rejected = render(
      <SubmissionStatusView locale="ar" appUrl="https://example.invalid" />,
    );
    expect(
      await screen.findByRole("link", { name: "submitAnother" }),
    ).toHaveAttribute("href", "/ar/submit");
    expect(screen.queryByLabelText("codeLabel")).not.toBeInTheDocument();
    rejected.unmount();
    status.mockResolvedValueOnce(result("pending"));
    render(
      <SubmissionStatusView locale="en" appUrl="https://example.invalid" />,
    );
    expect(await screen.findByText("pending")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "submitAnother" })).toBeNull();
  });
});
