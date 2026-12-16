import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mode: "member" as "guest" | "member" | "loading",
  items: [] as Array<Record<string, unknown>>,
  mutate: vi.fn(),
  invalidate: vi.fn(),
  pending: false,
}));

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace: string) => (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}));
vi.mock("./use-member", () => ({
  useMemberMode: () => mocks.mode,
  useSignInHref: () => "/en/sign-in?next=%2Fen%2Flistings%2Ffixture",
}));
vi.mock("./action-message", () => ({
  ActionMessage: ({ notice }: { notice: { text: string } | null }) =>
    notice ? <p role="status">{notice.text}</p> : null,
  useStateText: () => (_kind: string, fallback: string) => fallback,
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    useUtils: () => ({
      roadmaps: { memberListings: { invalidate: mocks.invalidate } },
    }),
    roadmaps: {
      memberListings: {
        useQuery: () => ({ data: { items: mocks.items } }),
      },
      setMemberListing: {
        useMutation: () => ({ mutate: mocks.mutate, isPending: mocks.pending }),
      },
    },
  },
}));

import { AddToRoadmap } from "./add-to-roadmap";
import { MemberRoadmapAdditions } from "./member-roadmap-additions";

const roadmaps = [
  { id: "r1", title: "Backend roadmap", href: "/roadmaps/backend" },
  { id: "r2", title: "Frontend roadmap", href: "/roadmaps/frontend" },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mode = "member";
  mocks.items = [];
});

describe("add to roadmap (prompt 61 P3.12)", () => {
  it("adds the listing to a chosen roadmap with an explicit desired state", () => {
    render(
      <AddToRoadmap
        locale="en"
        listingId="l1"
        title="Fixture resource"
        roadmaps={roadmaps}
      />,
    );
    const add = screen.getByRole("button", { name: /addToRoadmap.add/ });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription(/chooseFirst/);
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "r2" },
    });
    fireEvent.click(add);
    expect(mocks.mutate).toHaveBeenCalledWith(
      { roadmapId: "r2", listingId: "l1", added: true },
      expect.anything(),
    );
    const callbacks = mocks.mutate.mock.calls[0]?.[1] as {
      onSuccess: () => void;
    };
    act(() => callbacks.onSuccess());
    expect(screen.getByRole("status")).toHaveTextContent(
      "added Frontend roadmap",
    );
    expect(mocks.invalidate).toHaveBeenCalled();
  });

  it("lists roadmaps the listing is already on and removes it from one", () => {
    mocks.items = [
      { roadmapId: "r1", roadmapTitle: "Backend roadmap", listingId: "l1" },
    ];
    render(
      <AddToRoadmap
        locale="en"
        listingId="l1"
        title="Fixture resource"
        roadmaps={roadmaps}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Backend roadmap" }),
    ).toHaveAttribute("href", "/en/roadmaps/backend");
    // Only roadmaps it is not on yet remain as choices.
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual([
      "prepkit.detail.actions.addToRoadmap.placeholder",
      "Frontend roadmap",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /remove/ }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      { roadmapId: "r1", listingId: "l1", added: false },
      expect.anything(),
    );
  });

  it("asks a guest to sign in and come back, without a write", () => {
    mocks.mode = "guest";
    render(
      <AddToRoadmap
        locale="en"
        listingId="l1"
        title="Fixture resource"
        roadmaps={roadmaps}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /addToRoadmap.add/ }));
    expect(screen.getByRole("status")).toHaveTextContent(/signIn/);
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/en/sign-in?next=%2Fen%2Flistings%2Ffixture",
    );
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("renders nothing when no roadmap can take additions", () => {
    const { container } = render(
      <AddToRoadmap locale="en" listingId="l1" title="x" roadmaps={[]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("member additions on a roadmap", () => {
  it("shows the member's own resources apart from the steps, including retired ones", () => {
    mocks.items = [
      {
        listingId: "l1",
        listingSlug: "fixture",
        listingTitle: "Fixture resource",
        available: true,
      },
      {
        listingId: "l2",
        listingSlug: "gone",
        listingTitle: "Gone resource",
        available: false,
      },
    ];
    render(<MemberRoadmapAdditions locale="en" roadmapId="r1" />);
    expect(
      screen.getByRole("heading", { name: /yourResources/ }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Fixture resource" }),
    ).toHaveAttribute("href", "/en/listings/fixture");
    expect(screen.queryByRole("link", { name: "Gone resource" })).toBeNull();
    expect(screen.getByText(/unavailable/)).toBeVisible();
  });

  it("is invisible to guests", () => {
    mocks.mode = "guest";
    mocks.items = [{ listingId: "l1", listingTitle: "x", available: true }];
    const { container } = render(
      <MemberRoadmapAdditions locale="en" roadmapId="r1" />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
