import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { create, duplicateHint, verifyGuest, memberErrorCode } = vi.hoisted(
  () => ({
    create: vi.fn(),
    duplicateHint: vi.fn(),
    verifyGuest: vi.fn(),
    memberErrorCode: vi.fn((error: unknown) =>
      error instanceof Error ? error.message || null : null,
    ),
  }),
);

vi.mock("next-intl", () => ({
  useTranslations: () => {
    const t = (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key;
    t.rich = (key: string, tags: Record<string, () => React.ReactNode>) => (
      <>
        {key}
        {Object.values(tags).map((tag) => tag())}
      </>
    );
    return t;
  },
}));
vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({
    submissions: {
      create: { mutate: create },
      duplicateHint: { query: duplicateHint },
      verifyGuest: { mutate: verifyGuest },
    },
  }),
  memberErrorCode,
}));

import { SUBMISSION_DRAFT_KEY, SubmitForm } from "./submit-form";

const options = {
  types: [{ id: "resource", label: "Resource" }],
  categories: ["algorithms", "systems", "databases", "frontend"].map((id) => ({
    id,
    label: id,
  })),
  difficulties: [
    { id: "beginner", label: "Beginner" },
    { id: "medium", label: "Medium" },
    { id: "unknown", label: "Unknown" },
  ],
};

function form(signedIn = false) {
  return render(
    <SubmitForm
      locale="ar"
      signedIn={signedIn}
      signInHref="/ar/sign-in?next=%2Far%2Fsubmit"
      options={options}
    />,
  );
}

function fillValid(includeEmail = true) {
  fireEvent.change(screen.getByLabelText(/^urlLabel\b/), {
    target: { value: "https://resource.example.invalid/path" },
  });
  fireEvent.change(screen.getByLabelText(/^titleLabel\b/), {
    target: { value: " Synthetic resource " },
  });
  fireEvent.change(screen.getByLabelText(/^typeLabel\b/), {
    target: { value: "resource" },
  });
  fireEvent.change(screen.getByLabelText(/^descriptionLabel\b/), {
    target: { value: " Synthetic description " },
  });
  fireEvent.change(screen.getByLabelText(/^publisherLabel\b/), {
    target: { value: " Synthetic publisher " },
  });
  fireEvent.click(screen.getByLabelText(/^originalLabel\b/));
  if (includeEmail) {
    fireEvent.change(screen.getByLabelText(/^emailLabel\b/), {
      target: { value: " person@example.invalid " },
    });
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  duplicateHint.mockResolvedValue({ kind: "none" });
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

describe("submit-your-resource restore, required fields and notes (P1-32)", () => {
  it("never claims a restored draft for an untouched form and stores nothing", async () => {
    // Before the fix the empty form was saved on mount, so the next visit
    // said "We restored your draft." with nothing in it.
    const first = form(false);
    await waitFor(() =>
      expect(localStorage.getItem(SUBMISSION_DRAFT_KEY)).toBeNull(),
    );
    first.unmount();
    // A stored draft holding only preset choices is not a draft either.
    localStorage.setItem(
      SUBMISSION_DRAFT_KEY,
      JSON.stringify({ difficulty: "medium", priceModel: "free" }),
    );
    form(false);
    await waitFor(() =>
      expect(localStorage.getItem(SUBMISSION_DRAFT_KEY)).toBeNull(),
    );
    expect(screen.queryByText("draftRestored")).toBeNull();
    expect(screen.queryByText("discardDraft")).toBeNull();
    expect(screen.queryByText("draftSaved")).toBeNull();
  });

  it("restores a real draft with a Discard draft action that empties the form", async () => {
    localStorage.setItem(
      SUBMISSION_DRAFT_KEY,
      JSON.stringify({ title: "Saved title", categories: ["algorithms"] }),
    );
    form(false);
    expect(await screen.findByText("draftRestored")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue("Saved title");
    fireEvent.click(screen.getByRole("button", { name: "discardDraft" }));
    expect(screen.queryByText("draftRestored")).toBeNull();
    expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue("");
    expect(screen.getByLabelText("algorithms")).not.toBeChecked();
    await waitFor(() =>
      expect(localStorage.getItem(SUBMISSION_DRAFT_KEY)).toBeNull(),
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/^urlLabel\b/)).toHaveFocus(),
    );
  });

  it("marks every required field once, explains the mark once, and drops the second free note", () => {
    const { container } = form(false);
    const required = [
      "urlLabel",
      "titleLabel",
      "typeLabel",
      "descriptionLabel",
      "publisherLabel",
      "originalLabel",
      "emailLabel",
    ];
    for (const label of required)
      expect(screen.getByLabelText(new RegExp(`^${label}\\b`))).toHaveAttribute(
        "aria-required",
        "true",
      );
    for (const label of ["difficultyLabel", "priceLabel"])
      expect(
        screen.getByLabelText(new RegExp(`^${label}\\b`)),
      ).not.toHaveAttribute("aria-required");
    // One decorative mark per required label plus the one in the note.
    const marks = container.querySelectorAll("[data-required-mark]");
    expect(marks).toHaveLength(required.length + 1);
    for (const mark of marks) expect(mark).toHaveAttribute("aria-hidden");
    expect(container.querySelectorAll("[data-required-note]")).toHaveLength(1);
    // The page header says "Listing is free…"; the form no longer repeats it.
    expect(screen.queryByText("freeNote")).toBeNull();
  });
});

describe("submit-your-resource draft and handoff", () => {
  it("starts the level at unknown so a submitter never claims one by default", () => {
    // Prompt 62 P1-23: the form used to preselect "medium".
    form(false);
    expect(screen.getByLabelText(/^difficultyLabel\b/)).toHaveValue("unknown");
  });

  it("keeps text typed before hydration and lets it win over a saved draft", async () => {
    // Prompt 58 regression: pre-hydration input was erased by the first render.
    window.localStorage.setItem(
      SUBMISSION_DRAFT_KEY,
      JSON.stringify({
        url: "https://saved.example.invalid/old",
        title: "Saved title",
        type: "",
        difficulty: "",
        categories: [],
        description: "Saved description",
        publisher: "",
        priceModel: "free",
        original: false,
      }),
    );
    const ui = (
      <SubmitForm
        locale="en"
        signedIn={false}
        signInHref="/en/sign-in?next=%2Fen%2Fsubmit"
        options={options}
      />
    );
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(ui);
    const typed = (label: string, value: string) => {
      const node = Array.from(container.querySelectorAll("label")).find(
        (candidate) => candidate.textContent?.replace(/\*$/, "") === label,
      );
      const field = container.querySelector<HTMLInputElement>(
        `#${CSS.escape(node?.getAttribute("for") ?? "")}`,
      );
      expect(field, label).not.toBeNull();
      if (field) field.value = value;
    };
    typed("titleLabel", "Typed before hydration");
    typed("emailLabel", "typed@example.test");
    render(ui, { container, hydrate: true });
    await waitFor(() =>
      expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue(
        "Typed before hydration",
      ),
    );
    expect(screen.getByLabelText(/^urlLabel\b/)).toHaveValue(
      "https://saved.example.invalid/old",
    );
    expect(screen.getByLabelText(/^descriptionLabel\b/)).toHaveValue(
      "Saved description",
    );
    expect(screen.getByLabelText(/^emailLabel\b/)).toHaveValue(
      "typed@example.test",
    );
    container.remove();
  });

  it("preserves a complete guest draft and contact address through just-in-time sign-in", async () => {
    const view = form(false);
    fillValid();
    fireEvent.click(screen.getByLabelText("algorithms"));
    fireEvent.change(screen.getByLabelText(/^difficultyLabel\b/), {
      target: { value: "beginner" },
    });
    fireEvent.change(screen.getByLabelText(/^priceLabel\b/), {
      target: { value: "freemium" },
    });
    expect(screen.getByRole("link", { name: "signInInstead" })).toHaveAttribute(
      "href",
      "/ar/sign-in?next=%2Far%2Fsubmit",
    );
    await waitFor(() =>
      expect(
        JSON.parse(localStorage.getItem(SUBMISSION_DRAFT_KEY) ?? "{}"),
      ).toMatchObject({
        title: " Synthetic resource ",
        categories: ["algorithms"],
        difficulty: "beginner",
        priceModel: "freemium",
        original: true,
      }),
    );
    view.unmount();
    form(true);
    expect(await screen.findByText("draftRestored")).toBeInTheDocument();
    expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue(
      " Synthetic resource ",
    );
    expect(screen.getByLabelText("algorithms")).toBeChecked();
    expect(screen.getByText("signedInAs")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^emailLabel\b/)).not.toBeInTheDocument();
    expect(sessionStorage.getItem("prepkit:submission-email:v1")).toBe(
      "person@example.invalid",
    );
  });

  it("sanitizes a malformed persisted draft and bounds categories", async () => {
    localStorage.setItem(
      SUBMISSION_DRAFT_KEY,
      JSON.stringify({
        title: "Restored",
        categories: ["algorithms", 4, "systems", "databases", "frontend"],
      }),
    );
    form(true);
    expect(await screen.findByText("draftRestored")).toBeInTheDocument();
    expect(screen.getByLabelText("algorithms")).toBeChecked();
    expect(screen.getByLabelText("systems")).toBeChecked();
    expect(screen.getByLabelText("databases")).toBeChecked();
    expect(screen.getByLabelText("frontend")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("algorithms"));
    expect(screen.getByLabelText("algorithms")).not.toBeChecked();
  });

  it("falls back when persisted categories are not an array or session storage is refused", async () => {
    localStorage.setItem(
      SUBMISSION_DRAFT_KEY,
      JSON.stringify({ title: "Restored", categories: "not-an-array" }),
    );
    const originalGet = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      if (this === window.sessionStorage) throw new DOMException("denied");
      return originalGet.call(this, key);
    });
    form(true);
    expect(await screen.findByText("draftRestored")).toBeInTheDocument();
    expect(screen.getByLabelText("algorithms")).not.toBeChecked();
  });

  it("recovers from corrupt and refused browser storage", async () => {
    localStorage.setItem(SUBMISSION_DRAFT_KEY, "{");
    vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
      throw new DOMException("denied");
    });
    form(true);
    await waitFor(() =>
      expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue(""),
    );
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied");
    });
    fireEvent.change(screen.getByLabelText(/^titleLabel\b/), {
      target: { value: "Memory only" },
    });
    expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue("Memory only");
  });

  it("reports every required field and rejects non-HTTPS credentials", async () => {
    form(false);
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(screen.getByRole("alert")).toHaveTextContent("errorSummary");
    expect(screen.getAllByText("required").length).toBeGreaterThanOrEqual(7);
    fireEvent.change(screen.getByLabelText(/^urlLabel\b/), {
      target: { value: "https://user:pass@example.invalid" },
    });
    // Nothing was sent, so the action still reads "submit", not "retry".
    expect(screen.queryByRole("button", { name: "retry" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(screen.getByText("invalidUrl")).toBeInTheDocument();
  });

  it("shows format errors on blur and leaves required for submit (prompt 70 P3-8)", () => {
    form(false);
    const url = screen.getByLabelText(/^urlLabel\b/);
    // An empty field left behind shows nothing yet.
    fireEvent.blur(url);
    expect(url).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText("required")).toBeNull();
    fireEvent.change(url, {
      target: { value: "http://plain.example.invalid" },
    });
    fireEvent.blur(url);
    expect(url).toHaveAttribute("aria-invalid", "true");
    expect(screen.getAllByText("invalidUrl")).toHaveLength(1);
    expect(url.getAttribute("aria-describedby")).toMatch(/-url-error/);
    // No alert: the error is read with the field, once.
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(url, { target: { value: "https://ok.example.invalid" } });
    fireEvent.blur(url);
    expect(url).not.toHaveAttribute("aria-invalid");
    const email = screen.getByLabelText(/^emailLabel\b/);
    fireEvent.change(email, { target: { value: "not-an-address" } });
    fireEvent.blur(email);
    expect(screen.getByText("invalidEmail")).toBeInTheDocument();
    expect(screen.queryByText("required")).toBeNull();
  });

  it("focuses the first invalid field and links the summary to each one (SF.5)", () => {
    form(true);
    fireEvent.change(screen.getByLabelText(/^urlLabel\b/), {
      target: { value: "https://resource.example.invalid/path" },
    });
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    const title = screen.getByLabelText(/^titleLabel\b/);
    expect(title).toHaveFocus();
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title.getAttribute("aria-describedby")).toMatch(/-title-error$/);
    const alert = screen.getByRole("alert");
    expect(
      Array.from(alert.querySelectorAll("a")).map((link) => link.textContent),
    ).toEqual([
      "titleLabel",
      "typeLabel",
      "descriptionLabel",
      "publisherLabel",
      "originalLabel",
    ]);
    fireEvent.click(screen.getByRole("link", { name: "publisherLabel" }));
    expect(screen.getByLabelText(/^publisherLabel\b/)).toHaveFocus();
  });

  it("bounds the title and description", () => {
    form(true);
    fillValid(false);
    fireEvent.change(screen.getByLabelText(/^titleLabel\b/), {
      target: { value: "t".repeat(201) },
    });
    fireEvent.change(screen.getByLabelText(/^descriptionLabel\b/), {
      target: { value: "d".repeat(4001) },
    });
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(screen.getAllByText(/^tooLong:/)).toHaveLength(2);
    expect(create).not.toHaveBeenCalled();
  });

  it("detects listing and in-review duplicates on blur", async () => {
    duplicateHint
      .mockResolvedValueOnce({
        kind: "listing",
        slug: "existing-resource",
        title: "Existing resource",
      })
      .mockResolvedValueOnce({ kind: "in_review" })
      .mockRejectedValueOnce(new Error("synthetic"));
    form(true);
    const url = screen.getByLabelText(/^urlLabel\b/);
    fireEvent.change(url, { target: { value: "https://example.invalid/one" } });
    fireEvent.blur(url);
    expect(await screen.findByText(/^duplicateListing:/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "duplicateListingLink" }),
    ).toHaveAttribute("href", "/ar/listings/existing-resource");
    fireEvent.change(url, { target: { value: "https://example.invalid/two" } });
    fireEvent.blur(url);
    expect(await screen.findByText("duplicateReview")).toBeInTheDocument();
    fireEvent.change(url, { target: { value: "not-a-url" } });
    fireEvent.blur(url);
    await waitFor(() =>
      expect(screen.queryByText("duplicateReview")).not.toBeInTheDocument(),
    );
    fireEvent.change(url, {
      target: { value: "https://example.invalid/three" },
    });
    fireEvent.blur(url);
    await waitFor(() => expect(duplicateHint).toHaveBeenCalledTimes(3));
    expect(screen.queryByText("duplicateReview")).not.toBeInTheDocument();
  });

  it("submits a signed-in member directly and stores only the private status token", async () => {
    create.mockResolvedValue({
      kind: "created",
      status: "pending",
      statusToken: "synthetic-status-token",
    });
    form(true);
    fillValid(false);
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText("sentTitle")).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        locale: "ar",
        listingKind: "free_with_badge",
        proposal: expect.objectContaining({
          title: "Synthetic resource",
          description: "Synthetic description",
          url: "https://resource.example.invalid/path",
          publisherName: "Synthetic publisher",
          originalContentConfirmed: true,
        }),
      }),
    );
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("email");
    expect(localStorage.getItem(SUBMISSION_DRAFT_KEY)).toBeNull();
    expect(screen.getByRole("link", { name: "statusLink" })).toHaveAttribute(
      "href",
      "/ar/submit/status#token=synthetic-status-token",
    );
    fireEvent.click(screen.getByRole("button", { name: "copyStatusLink" }));
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalled(),
    );
  });

  it("tolerates refused draft removal and reports refused status-link copy", async () => {
    create.mockResolvedValue({
      kind: "created",
      status: "pending",
      statusToken: "synthetic-status-token",
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("denied");
    });
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(
      new DOMException("denied"),
    );
    form(true);
    fillValid(false);
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    await screen.findByText("sentTitle");
    fireEvent.click(screen.getByRole("button", { name: "copyStatusLink" }));
    expect(
      screen.getByRole("button", { name: "copyStatusLink" }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "submitAnother" }));
    expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue("");
  });

  it("ignores a repeated create while the first request is pending", async () => {
    let resolve!: (value: {
      kind: "created";
      status: "pending";
      statusToken: string;
    }) => void;
    create.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    form(true);
    fillValid(false);
    const submit = screen.getByRole("button", { name: "submit" });
    const submissionForm = submit.closest("form")!;
    fireEvent.submit(submissionForm);
    expect(
      await screen.findByRole("button", { name: "submitting" }),
    ).toBeDisabled();
    fireEvent.submit(submissionForm);
    expect(create).toHaveBeenCalledOnce();
    resolve({
      kind: "created",
      status: "pending",
      statusToken: "synthetic-status-token",
    });
    expect(await screen.findByText("sentTitle")).toBeInTheDocument();
  });

  it("verifies a guest email code before completing", async () => {
    create.mockResolvedValue({
      kind: "created",
      status: "draft",
      statusToken: "synthetic-guest-status-token",
    });
    verifyGuest.mockResolvedValue({ status: "pending" });
    form(false);
    fillValid();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText("verifyTitle")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(screen.getByRole("alert")).toHaveTextContent("codeInvalid");
    // Prompt 58 (D33): the code step has a way back, and sending the same
    // form again asks the server for a fresh code.
    fireEvent.click(screen.getByRole("button", { name: "backToForm" }));
    expect(screen.getByLabelText(/urlLabel/)).toHaveValue(
      "https://resource.example.invalid/path",
    );
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText("verifyTitle")).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(2);
    const code = "x".repeat(43);
    fireEvent.change(screen.getByLabelText(/^codeLabel\b/), {
      target: { value: code },
    });
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(await screen.findByText("sentTitle")).toBeInTheDocument();
    expect(verifyGuest).toHaveBeenCalledWith({ token: code });
  });

  it("ignores a repeated guest verification while the first is pending", async () => {
    create.mockResolvedValue({
      kind: "created",
      status: "draft",
      statusToken: "synthetic-guest-status-token",
    });
    let resolve!: (value: { status: "pending" }) => void;
    verifyGuest.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    form(false);
    fillValid();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    await screen.findByText("verifyTitle");
    fireEvent.change(screen.getByLabelText(/^codeLabel\b/), {
      target: { value: "x".repeat(43) },
    });
    const verifyForm = screen
      .getByRole("button", { name: "verify" })
      .closest("form")!;
    fireEvent.submit(verifyForm);
    expect(
      await screen.findByRole("button", { name: "verifying" }),
    ).toBeDisabled();
    fireEvent.submit(verifyForm);
    expect(verifyGuest).toHaveBeenCalledOnce();
    resolve({ status: "pending" });
    expect(await screen.findByText("sentTitle")).toBeInTheDocument();
  });

  it.each([
    ["NOT_FOUND", "codeInvalid"],
    ["BAD_REQUEST", "codeInvalid"],
    ["", "offline"],
    ["INTERNAL_SERVER_ERROR", "failed"],
  ])("maps guest verification error %j", async (code, text) => {
    create.mockResolvedValue({
      kind: "created",
      status: "draft",
      statusToken: "synthetic-guest-status-token",
    });
    verifyGuest.mockRejectedValue(new Error(code));
    form(false);
    fillValid();
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    await screen.findByText("verifyTitle");
    fireEvent.change(screen.getByLabelText(/^codeLabel\b/), {
      target: { value: "x".repeat(43) },
    });
    fireEvent.click(screen.getByRole("button", { name: "verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
  });

  it("renders duplicate results with a generic fallback when recheck fails or is empty", async () => {
    create.mockResolvedValue({ kind: "duplicate" });
    duplicateHint.mockRejectedValueOnce(new Error("synthetic"));
    form(true);
    fillValid(false);
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText("duplicateReview")).toBeInTheDocument();
  });

  it("renders a listing duplicate and converts an empty recheck to in-review", async () => {
    create.mockResolvedValue({ kind: "duplicate" });
    duplicateHint.mockResolvedValueOnce({
      kind: "listing",
      slug: "existing-resource",
      title: "Existing resource",
    });
    const view = form(true);
    fillValid(false);
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(
      await screen.findByRole("link", { name: "duplicateListingLink" }),
    ).toHaveAttribute("href", "/ar/listings/existing-resource");
    view.unmount();

    duplicateHint.mockResolvedValueOnce({ kind: "none" });
    form(true);
    fillValid(false);
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(await screen.findByText("duplicateReview")).toBeInTheDocument();
  });

  it.each([
    ["TOO_MANY_REQUESTS", "rateLimited"],
    ["BAD_REQUEST", "errorSummary"],
    ["", "offline"],
    ["INTERNAL_SERVER_ERROR", "failed"],
  ])(
    "maps create failure %j without deleting the draft",
    async (code, text) => {
      create.mockRejectedValue(new Error(code));
      form(true);
      fillValid(false);
      fireEvent.click(screen.getByRole("button", { name: "submit" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      // A failed send offers "retry"; a server validation error does not.
      expect(
        screen.getByRole("button", {
          name: code === "BAD_REQUEST" ? "submit" : "retry",
        }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue(
        " Synthetic resource ",
      );
    },
  );

  it("keeps a valid draft while offline, then clears and starts another after success", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    form(true);
    fillValid(false);
    fireEvent.click(screen.getByRole("button", { name: "submit" }));
    expect(screen.getByRole("alert")).toHaveTextContent("offline");
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
    create.mockResolvedValue({
      kind: "created",
      status: "pending",
      statusToken: "synthetic-status-token",
    });
    fireEvent.click(screen.getByRole("button", { name: "retry" }));
    await screen.findByText("sentTitle");
    fireEvent.click(screen.getByRole("button", { name: "submitAnother" }));
    expect(screen.getByLabelText(/^titleLabel\b/)).toHaveValue("");
  });
});
