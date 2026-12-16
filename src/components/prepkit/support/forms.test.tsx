import {
  SUPPORT_BODY_MAX,
  SUPPORT_MESSAGE_MIN,
  SUPPORT_SUBJECT_MAX,
  SUPPORT_SUBJECT_MIN,
  supportCreate,
} from "@/lib/prepkit/support";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import type React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import ar from "../../../../messages/ar.json";
import en from "../../../../messages/en.json";
import { SupportForm } from "./forms";
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  toast: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock("@/lib/prepkit/member-client", () => ({
  memberApi: () => ({
    support: {
      create: { mutate: mocks.create },
    },
  }),
  memberRequestId: () => crypto.randomUUID(),
  memberErrorCode: () => null,
}));
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
});
function withIntl(node: React.ReactNode, locale: "en" | "ar" = "en") {
  const messages = (locale === "ar"
    ? ar
    : en) as unknown as AbstractIntlMessages;
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <div dir={locale === "ar" ? "rtl" : "ltr"}>{node}</div>
    </NextIntlClientProvider>
  );
}
const subject = () => screen.getByLabelText(/^Subject/);
const message = () => screen.getByLabelText(/^Message/);
it("shows the server length rules up front, from the shared constants", () => {
  render(
    withIntl(
      <SupportForm
        mode="new"
        owner="one"
        locale="en"
        labels={en.prepkit.support}
        email="one@example.test"
      />,
    ),
  );
  expect(
    screen.getByText(
      `${SUPPORT_SUBJECT_MIN} to ${SUPPORT_SUBJECT_MAX} characters.`,
    ),
  ).toBeVisible();
  expect(
    screen.getByText(
      new RegExp(
        `^${SUPPORT_MESSAGE_MIN} to ${SUPPORT_BODY_MAX} characters\\.`,
      ),
    ),
  ).toBeVisible();
  expect(subject()).toHaveAttribute("maxLength", String(SUPPORT_SUBJECT_MAX));
  expect(subject()).toHaveAttribute("aria-required", "true");
  expect(subject().getAttribute("aria-describedby")).toMatch(/-hint/);
  // The live counters start at zero of the limit.
  expect(screen.getByText(`0/${SUPPORT_SUBJECT_MAX}`)).toBeInTheDocument();
  expect(screen.getByText(`0/${SUPPORT_BODY_MAX}`)).toBeInTheDocument();
  expect(document.querySelector("[data-required-note]")).toHaveTextContent(
    "Fields marked * are required.",
  );
});
it("keeps the form limits in step with the server schema", () => {
  const base = {
    requestId: crypto.randomUUID(),
    category: "account",
    locale: "en",
  };
  const ok = {
    ...base,
    subject: "x".repeat(SUPPORT_SUBJECT_MIN),
    body: "y".repeat(SUPPORT_MESSAGE_MIN),
  };
  expect(supportCreate.safeParse(ok).success).toBe(true);
  expect(
    supportCreate.safeParse({
      ...ok,
      subject: "x".repeat(SUPPORT_SUBJECT_MIN - 1),
    }).success,
  ).toBe(false);
  expect(
    supportCreate.safeParse({
      ...ok,
      subject: "x".repeat(SUPPORT_SUBJECT_MAX + 1),
    }).success,
  ).toBe(false);
  expect(
    supportCreate.safeParse({
      ...ok,
      body: "y".repeat(SUPPORT_MESSAGE_MIN - 1),
    }).success,
  ).toBe(false);
  expect(
    supportCreate.safeParse({ ...ok, body: "y".repeat(SUPPORT_BODY_MAX + 1) })
      .success,
  ).toBe(false);
});
it("shows per-field errors and a summary, and focuses the first invalid field", async () => {
  render(
    withIntl(
      <SupportForm
        mode="new"
        owner="one"
        locale="en"
        labels={en.prepkit.support}
        email="one@example.test"
      />,
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Send request" })).toBeEnabled(),
  );
  fireEvent.change(message(), { target: { value: "too short" } });
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  const summary = await screen.findByRole("alert");
  expect(summary).toHaveTextContent(
    "Fix the highlighted fields and send again.",
  );
  expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
    "Subject",
    "Message",
  ]);
  expect(subject()).toHaveAttribute("aria-invalid", "true");
  expect(message()).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText("This field is required.")).toBeVisible();
  expect(
    screen.getByText(`Use at least ${SUPPORT_MESSAGE_MIN} characters.`),
  ).toBeVisible();
  await waitFor(() => expect(subject()).toHaveFocus());
  expect(mocks.create).not.toHaveBeenCalled();
  // Editing a field clears only its error.
  fireEvent.change(subject(), { target: { value: "Account issue" } });
  expect(subject()).not.toHaveAttribute("aria-invalid");
  expect(message()).toHaveAttribute("aria-invalid", "true");
});
it("shows a too-short field on blur but leaves an empty one for submit (prompt 70 P3-8)", async () => {
  render(
    withIntl(
      <SupportForm
        mode="new"
        owner="one"
        locale="en"
        labels={en.prepkit.support}
        email="one@example.test"
      />,
    ),
  );
  fireEvent.blur(subject());
  expect(subject()).not.toHaveAttribute("aria-invalid");
  fireEvent.change(subject(), { target: { value: "abc" } });
  fireEvent.blur(subject());
  expect(subject()).toHaveAttribute("aria-invalid", "true");
  expect(
    screen.getAllByText(`Use at least ${SUPPORT_SUBJECT_MIN} characters.`),
  ).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("This field is required.")).toBeNull();
  fireEvent.change(subject(), { target: { value: "Account issue" } });
  fireEvent.blur(subject());
  expect(subject()).not.toHaveAttribute("aria-invalid");
});
it("names the reply address in an isolated LTR span with a full stop description", () => {
  render(
    withIntl(
      <SupportForm
        mode="new"
        owner="one"
        locale="en"
        labels={en.prepkit.support}
        email="one@example.test"
      />,
    ),
  );
  const line = document.querySelector("[data-reply-to]");
  expect(line).toHaveTextContent("We'll reply to: one@example.test");
  const bdi = line?.querySelector("bdi");
  expect(bdi).toHaveAttribute("dir", "ltr");
  expect(bdi).toHaveTextContent("one@example.test");
  expect(en.prepkit.support.description).toBe("Get help with your account.");
});
it("renders the Arabic form with the address isolated left to right", async () => {
  render(
    withIntl(
      <SupportForm
        mode="new"
        owner="one"
        locale="ar"
        labels={ar.prepkit.support}
        email="one@example.test"
      />,
      "ar",
    ),
  );
  expect(
    document.querySelector("[data-reply-to] bdi[dir='ltr']"),
  ).toHaveTextContent("one@example.test");
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: ar.prepkit.support.send }),
    ).toBeEnabled(),
  );
  fireEvent.click(
    screen.getByRole("button", { name: ar.prepkit.support.send }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    ar.prepkit.support.errorSummary,
  );
});
it("toasts a successful send and opens the new request", async () => {
  mocks.create.mockResolvedValue({ publicId: "PK-ABCDEF12" });
  render(
    withIntl(
      <SupportForm
        mode="new"
        owner="one"
        locale="en"
        labels={en.prepkit.support}
        email="one@example.test"
      />,
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Send request" })).toBeEnabled(),
  );
  fireEvent.change(subject(), { target: { value: "Account issue" } });
  fireEvent.change(message(), {
    target: { value: "Please help me access this account." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() =>
    expect(mocks.toast).toHaveBeenCalledWith(en.prepkit.support.saved),
  );
  expect(mocks.push).toHaveBeenCalledWith("/en/member/support/PK-ABCDEF12");
});
it("preserves request and draft after failure and refresh", async () => {
  mocks.create.mockRejectedValue(new Error("offline"));
  const props = {
    mode: "new" as const,
    owner: "one",
    locale: "en" as const,
    labels: en.prepkit.support,
    email: "one@example.test",
  };
  const view = render(withIntl(<SupportForm {...props} />));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Send request" })).toBeEnabled(),
  );
  fireEvent.change(subject(), {
    target: { value: "Account issue" },
  });
  fireEvent.change(message(), {
    target: { value: "Please help me access this account." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    en.prepkit.support.offline,
  );
  const first = mocks.create.mock.calls[0]?.[0];
  view.unmount();
  render(withIntl(<SupportForm {...props} />));
  await waitFor(() => expect(subject()).toHaveValue("Account issue"));
  fireEvent.click(screen.getByRole("button", { name: "Send request" }));
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
  expect(mocks.create.mock.calls[1]?.[0].requestId).toBe(first.requestId);
});
