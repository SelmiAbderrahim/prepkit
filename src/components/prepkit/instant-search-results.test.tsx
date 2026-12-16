import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ useQuery: vi.fn(), refetch: vi.fn() }));

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace: string) => (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));
vi.mock("@/components/query-providers", () => ({
  QueryProviders: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: { listings: { search: { useQuery: mocks.useQuery } } },
}));

import InstantSearchResults from "./instant-search-results";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.refetch.mockResolvedValue(undefined);
});

describe("instant search result semantics", () => {
  it("renders loading and error recovery states", () => {
    mocks.useQuery.mockReturnValueOnce({
      isFetching: true,
      isError: false,
      data: undefined,
      refetch: mocks.refetch,
    });
    const first = render(<InstantSearchResults query="graph" />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    expect(screen.getByRole("region")).toHaveAttribute("aria-busy", "true");
    first.unmount();

    mocks.useQuery.mockReturnValueOnce({
      isFetching: false,
      isError: true,
      data: undefined,
      refetch: mocks.refetch,
    });
    render(<InstantSearchResults query="graph" />);
    fireEvent.click(screen.getByRole("button", { name: /retry/ }));
    expect(mocks.refetch).toHaveBeenCalledOnce();
  });

  it("renders featured and sponsored labels, disclosure, links and totals", () => {
    mocks.useQuery.mockReturnValue({
      isFetching: false,
      isError: false,
      data: {
        total: 2,
        items: [
          {
            id: "one",
            title: "Featured fixture",
            url: "https://resource.example/one",
            type: "book",
            categories: ["system-design", "algorithms"],
            featured: true,
            sponsored: false,
          },
          {
            id: "two",
            title: "Sponsored fixture",
            url: "https://resource.example/two",
            type: "tool",
            categories: [],
            featured: false,
            sponsored: true,
            disclosure: "Synthetic paid placement",
          },
        ],
      },
      refetch: mocks.refetch,
    });
    const onOptions = vi.fn();
    render(
      <div dir="rtl">
        <InstantSearchResults
          query="graph"
          listboxId="lb"
          activeIndex={1}
          onOptions={onOptions}
        />
      </div>,
    );
    expect(mocks.useQuery).toHaveBeenCalledWith(
      { query: "graph", limit: 5 },
      { retry: false, refetchOnWindowFocus: false },
    );
    expect(screen.getByRole("status")).toHaveTextContent('"count":2');
    expect(
      screen.getByRole("option", { name: /Featured fixture/ }),
    ).toHaveTextContent(/featured/);
    expect(
      screen.getByRole("option", { name: /Sponsored fixture/ }),
    ).toHaveAttribute("rel", "sponsored noopener noreferrer");
    expect(screen.getByText(/Synthetic paid placement/)).toBeVisible();
    // Prompt 62 P1-27: a listbox of options with type and category.
    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveAttribute("id", "lb");
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.id)).toEqual([
      "lb-option-0",
      "lb-option-1",
    ]);
    expect(options[0]).toHaveAttribute("aria-selected", "false");
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(options[0]).toHaveAttribute("tabindex", "-1");
    expect(
      options[0]?.querySelector("[data-pk-option-meta]"),
    ).toHaveTextContent(
      "prepkit.registries.listingTypes.book · prepkit.registries.categories.systemDesign.name",
    );
    expect(
      options[1]?.querySelector("[data-pk-option-meta]"),
    ).toHaveTextContent(/^prepkit.registries.listingTypes.tool$/);
    expect(onOptions).toHaveBeenLastCalledWith(2);
  });
});
