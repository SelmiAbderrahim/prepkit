import { render, screen, within } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Prompt 61 P4.2: approved companies grouped by the policy state shown. */
const mocks = vi.hoisted(() => ({
  companies: vi.fn(),
  index: vi.fn(),
  metadata: vi.fn((input: Record<string, unknown>) => input),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      `${namespace}.${key}`,
}));
vi.mock("@/server/db/client", () => ({ db: {} }));
// Prompt 67: change history has its own tests; this route test stubs it.
vi.mock("@/server/prepkit/company-changes", () => ({
  companyChangeHistory: async () => new Map(),
}));
vi.mock("@/components/prepkit/company-changes/change-history", () => ({
  CompanyChangeHistory: () => null,
}));
vi.mock("@/server/prepkit/company-questions", () => ({
  companiesByPolicy: mocks.companies,
}));
vi.mock("@/server/prepkit/directory-pages", () => ({
  directoryIndex: mocks.index,
}));
vi.mock("@/lib/prepkit/metadata", () => ({ prepkitMetadata: mocks.metadata }));
vi.mock("@/components/seo/json-ld", () => ({ JsonLd: () => null }));
vi.mock("@/components/prepkit/detail/member-boundary", () => ({
  MemberActionsBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("@/components/prepkit/detail/lazy-favorite-toggle", () => ({
  LazyFavoriteToggle: ({
    targetType,
    targetId,
  }: { targetType: string; targetId: string }) => (
    <button type="button" data-target={`${targetType}:${targetId}`}>
      save
    </button>
  ),
}));
vi.mock("@/components/prepkit/detail/guest-sync-offer", () => ({
  GuestSyncOffer: () => <section data-testid="guest-sync" />,
}));
vi.mock("@/components/prepkit/notices", () => ({
  AiPolicyNotice: ({ status }: { status: string }) => (
    <aside data-testid="policy">{status}</aside>
  ),
}));

import CompanyPoliciesPage, { generateMetadata } from "./page";

const company = (
  id: string,
  name: string,
  allowsAI: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  name,
  allowsAI,
  verificationStatus: "verified",
  policyStale: false,
  policySourceUrl: `https://example.com/${id}`,
  sourcePublishedAt: new Date("2026-09-01T00:00:00Z"),
  verifiedAt: new Date("2026-10-01T00:00:00Z"),
  ...extra,
});

const props = (policy?: string) => ({
  params: Promise.resolve({ locale: "en" }),
  searchParams: Promise.resolve(policy ? { policy } : {}),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.companies.mockResolvedValue([
    company("c1", "Acme", "yes"),
    company("c2", "Bolt", "no"),
    company("c3", "Crux", "yes", { policyStale: true }),
    company("c4", "Dyne", "some_rounds", { verificationStatus: "unverified" }),
  ]);
  mocks.index.mockResolvedValue([
    { family: "company", slug: "acme", company: { id: "c1" } },
  ]);
});

describe("company AI-policy index", () => {
  it("keeps unknown policies out of the default reviewed index and exposes them through their filter", async () => {
    render(await CompanyPoliciesPage(props()));
    expect(
      screen.getAllByTestId("policy").map((node) => node.textContent),
    ).toEqual(["yes", "no"]);
    expect(screen.getByRole("link", { name: "Acme" })).toHaveAttribute(
      "href",
      "/en/companies/acme",
    );
    expect(screen.getAllByText("save")).toHaveLength(2);
    expect(screen.getByTestId("guest-sync")).toBeInTheDocument();
    const filters = screen.getByRole("navigation", {
      name: "prepkit.companies.policyIndex.filterLabel",
    });
    const unknown = within(filters).getByRole("link", {
      name: /allowsAI\.unknown/,
    });
    expect(unknown).toHaveAttribute(
      "href",
      "/en/companies/ai-policies?policy=unknown",
    );
    expect(unknown.textContent).toContain("2");

    render(await CompanyPoliciesPage(props("unknown")));
    const lists = document.querySelectorAll("[data-company-policy]");
    // 2 reviewed rows from the first render plus 2 unknown rows from the
    // explicit Unknown filter.
    expect(lists).toHaveLength(4);
  });

  it("is indexable only unfiltered with companies; filtered and errors are utility", async () => {
    await generateMetadata(props());
    expect(mocks.metadata).toHaveBeenLastCalledWith(
      expect.objectContaining({
        path: "/companies/ai-policies",
        visibility: "public",
      }),
    );
    await generateMetadata(props("no"));
    expect(mocks.metadata).toHaveBeenLastCalledWith(
      expect.objectContaining({ visibility: "utility" }),
    );
    await generateMetadata(props("bogus"));
    expect(mocks.metadata).toHaveBeenLastCalledWith(
      expect.objectContaining({ visibility: "public" }),
    );
    mocks.companies.mockRejectedValue(new Error("offline"));
    await generateMetadata(props());
    expect(mocks.metadata).toHaveBeenLastCalledWith(
      expect.objectContaining({ visibility: "utility" }),
    );
    render(await CompanyPoliciesPage(props()));
    expect(
      screen.getByText("prepkit.companies.policyIndex.errorTitle"),
    ).toBeDefined();
  });

  it("renders an empty state without filters when no company is approved", async () => {
    mocks.companies.mockResolvedValue([]);
    render(await CompanyPoliciesPage(props()));
    expect(
      screen.getByText("prepkit.companies.policyIndex.empty"),
    ).toBeDefined();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
