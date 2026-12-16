import { render, screen, within } from "@testing-library/react";
import { TRPCError } from "@trpc/server";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "../../../../messages/ar.json";
import en from "../../../../messages/en.json";

/**
 * Prompt 62 P1-21: the member support list. With no requests it shows the
 * shared EmptyState ("No requests yet" and a description) instead of bare
 * text; the page description ends with a full stop in every locale; the
 * new-request page wraps its form with the client copy it needs.
 */
const mocks = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  memberList: vi.fn(),
  memberDetail: vi.fn(),
  boundary: vi.fn(),
  form: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getMessages: async ({ locale }: { locale: string }) =>
    locale === "ar" ? ar : en,
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/lib/env", () => ({ env: { SUPPORT_INBOX_EMAIL: undefined } }));
vi.mock("@/server/prepkit/shell-viewer", () => ({
  getShellViewer: async () => ({
    status: "member",
    userId: "member-1",
    email: "one@example.test",
    name: "One",
  }),
}));
vi.mock("@/lib/trpc/server-caller", () => ({
  createTRPCApi: async () => ({
    support: { memberList: mocks.memberList, memberDetail: mocks.memberDetail },
  }),
}));
vi.mock("@/components/prepkit/growth/growth-boundary", () => ({
  GrowthBoundary: (props: {
    extra?: string[];
    ui?: string[];
    children: React.ReactNode;
  }) => {
    mocks.boundary(props.extra, props.ui);
    return <div data-boundary>{props.children}</div>;
  },
}));
vi.mock("./forms", () => ({
  SupportForm: (props: { mode: string; email?: string }) => {
    mocks.form(props);
    return <form aria-label="support form" />;
  },
  ResolveSupport: () => <button type="button">resolve</button>,
}));
vi.mock("./thread", () => ({
  SupportThread: ({ messages }: { messages: { body: string }[] }) => (
    <ol>
      {messages.map((message) => (
        <li key={message.body}>{message.body}</li>
      ))}
    </ol>
  ),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("not-found");
  },
}));

import { MemberSupportList, NewSupportRequest, SupportDetail } from "./pages";

const props = (locale: "en" | "ar") => ({
  params: Promise.resolve({ locale }),
  searchParams: Promise.resolve({}),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.memberList.mockResolvedValue([]);
});

describe("member support pages", () => {
  it("shows the shared empty state with a description and a start action", async () => {
    render(await MemberSupportList(props("en")));
    expect(
      screen.getByRole("heading", { level: 1, name: "Support" }),
    ).toBeVisible();
    expect(screen.getByText("Get help with your account.")).toBeVisible();
    const empty = screen
      .getByRole("heading", { name: "No requests yet" })
      .closest("section, div") as HTMLElement;
    expect(empty).toBeTruthy();
    expect(
      screen.getByText(
        "Send us a message and follow the conversation here or by email.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "New request" })).toHaveAttribute(
      "href",
      "/en/member/support/new",
    );
  });

  it("renders the Arabic empty state", async () => {
    render(await MemberSupportList(props("ar")));
    expect(
      screen.getByRole("heading", { name: ar.prepkit.support.emptyTitle }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: ar.prepkit.support.newRequest }),
    ).toHaveAttribute("href", "/ar/member/support/new");
  });

  it("ends the support description with a full stop in every locale", async () => {
    for (const locale of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]) {
      const catalog = (await import(`../../../../messages/${locale}.json`))
        .default as typeof en;
      expect(catalog.prepkit.support.description).toMatch(/[.。]$/);
    }
  });

  it("gives the new-request form its client copy and the reply address", async () => {
    render(await NewSupportRequest(props("en")));
    expect(mocks.boundary).toHaveBeenCalledWith(["support"], ["form"]);
    expect(mocks.form).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "new", email: "one@example.test" }),
    );
    expect(
      within(document.body).getByRole("form", { name: "support form" }),
    ).toBeInTheDocument();
  });
});

describe("one support request", () => {
  const ID = "PK-ABCDEF123456";
  const detail = (status: string) => ({
    ticket: {
      publicId: ID,
      subject: "Cannot export my data",
      status,
      category: "account",
    },
    messages: [{ body: "The export button does nothing." }],
  });
  const open = (publicId = ID) =>
    SupportDetail({
      params: Promise.resolve({ locale: "en", publicId }),
      searchParams: Promise.resolve({}),
    } as never);

  it("shows an open conversation with a reply form and a resolve action", async () => {
    mocks.memberDetail.mockResolvedValue(detail("awaiting_member"));
    render(await open(ID.toLowerCase()));
    expect(mocks.memberDetail).toHaveBeenCalledWith({ publicId: ID });
    expect(
      screen.getByRole("heading", { level: 1, name: "Cannot export my data" }),
    ).toBeVisible();
    expect(screen.getByText("The export button does nothing.")).toBeVisible();
    expect(mocks.form).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "member", publicId: ID }),
    );
    expect(screen.getByRole("button", { name: "resolve" })).toBeVisible();
  });

  it("offers no resolve action once the request is resolved", async () => {
    mocks.memberDetail.mockResolvedValue(detail("resolved"));
    render(await open());
    expect(screen.getByRole("form", { name: "support form" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "resolve" })).toBeNull();
  });

  it("replaces the reply form of a closed request with a new-request link", async () => {
    mocks.memberDetail.mockResolvedValue(detail("closed"));
    render(await open());
    expect(screen.queryByRole("form")).toBeNull();
    expect(
      screen.getByRole("link", { name: en.prepkit.support.newRequest }),
    ).toHaveAttribute("href", "/en/member/support/new");
  });

  it("hides a malformed id and another member's request, and reports other failures", async () => {
    await expect(open("nope")).rejects.toThrow("not-found");
    expect(mocks.memberDetail).not.toHaveBeenCalled();
    mocks.memberDetail.mockRejectedValue(new TRPCError({ code: "NOT_FOUND" }));
    await expect(open()).rejects.toThrow("not-found");
    mocks.memberDetail.mockRejectedValue(new Error("database down"));
    await expect(open()).rejects.toThrow("database down");
  });
});
