import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActiveSearchFilters } from "./active-search-filters";
import { pkCheckboxClass } from "./choice";
import { FacetFilterRail, visibleFacetGroups } from "./facet-filter-rail";
import {
  FACET_FOCUS_KEY,
  ResultsAnnouncer,
  SEARCH_ANNOUNCE_KEY,
} from "./facet-form-enhancer";
import {
  PendingRegion,
  finishRouteProgress,
  useRouteProgressActive,
} from "./route-progress";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async () => (key: string, values?: Record<string, unknown>) =>
      `${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));

describe("shareable search filters (prompt 61 P3.8)", () => {
  it("renders checkbox groups in one GET form, five choices first, selected values first", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      facet: "company",
      value: `company-${i}`,
      count: 8 - i,
    }));
    render(
      await FacetFilterRail({
        locale: "ar",
        current: { q: "graphs", sort: "checked", company: ["company-7"] },
        facets: rows,
        total: 100,
        idPrefix: "rail",
      }),
    );
    const form = screen.getByRole("form", { name: "ui.filters.title" });
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/ar/search");
    // Query and sort travel with the form; the page never does.
    expect(form.querySelector('input[type=hidden][name="q"]')).toHaveValue(
      "graphs",
    );
    expect(form.querySelector('input[type=hidden][name="sort"]')).toHaveValue(
      "checked",
    );
    expect(form.querySelector('[name="page"]')).toBeNull();
    // Prompt 70 P1-1: the top five rows render; the other three load with
    // a plain link (no JavaScript needed), not as hidden markup.
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(5);
    // The selected value moves to the top of its group and stays checked.
    expect(boxes[0]).toHaveAttribute("value", "company-7");
    expect(boxes[0]).toBeChecked();
    expect(boxes[0]).toHaveAttribute("name", "company");
    expect(
      boxes.filter((box) => (box as HTMLInputElement).checked),
    ).toHaveLength(1);
    const more = screen.getByRole("link", {
      name: 'search.showMore {"count":3}',
    });
    expect(more).toHaveAttribute(
      "href",
      "/ar/search?q=graphs&company=company-7&sort=checked&more=company#rail-company-legend",
    );
    expect(more).toHaveAttribute("rel", "nofollow");
    // Each group is a labelled fieldset.
    expect(
      screen.getByRole("group", { name: "ui.filters.groups.company" }),
    ).toBeInTheDocument();
  });

  it("keeps a selected value with no remaining matches visible and checked", async () => {
    render(
      await FacetFilterRail({
        locale: "en",
        current: { topic: ["trees", "graphs"] },
        facets: [{ facet: "topic", value: "trees", count: 3 }],
        total: 3,
        idPrefix: "sheet",
      }),
    );
    const graphs = screen.getByRole("checkbox", { name: /graphs/ });
    expect(graphs).toBeChecked();
    expect(graphs.closest("label")).toHaveTextContent('{"count":0}');
    expect(graphs).toHaveAttribute("id", "sheet-topic-graphs");
  });

  it("submits once after quick changes and remembers the changed box", async () => {
    vi.useFakeTimers();
    render(
      await FacetFilterRail({
        locale: "en",
        current: {},
        facets: [
          { facet: "type", value: "book", count: 2 },
          { facet: "type", value: "course", count: 1 },
        ],
        total: 3,
        idPrefix: "rail",
      }),
    );
    const form = screen.getByRole("form") as HTMLFormElement;
    const submit = vi.fn();
    form.requestSubmit = submit;
    fireEvent.click(screen.getByRole("checkbox", { name: /book/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /course/ }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "search.facetsUpdating",
    );
    act(() => vi.advanceTimersByTime(400));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(FACET_FOCUS_KEY)).toBe("rail-type-course");
    expect(sessionStorage.getItem(SEARCH_ANNOUNCE_KEY)).toBe("1");
    vi.useRealTimers();
  });

  it("announces the new range once, without moving focus", async () => {
    sessionStorage.setItem(SEARCH_ANNOUNCE_KEY, "1");
    vi.useFakeTimers();
    render(<ResultsAnnouncer text="Showing 1 to 20 of 57 results" />);
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Showing 1 to 20 of 57 results",
    );
    expect(sessionStorage.getItem(SEARCH_ANNOUNCE_KEY)).toBeNull();
    vi.useRealTimers();
  });

  it("removes one value at a time and clears all filters while keeping query and sort", async () => {
    render(
      await ActiveSearchFilters({
        locale: "en",
        current: {
          q: "python",
          company: "acme",
          price: ["free", "paid"],
          sort: "newest",
          page: 3,
        },
      }),
    );
    expect(
      screen.getByRole("link", { name: 'ui.filters.remove {"label":"acme"}' }),
    ).toHaveAttribute(
      "href",
      "/en/search?q=python&price=free&price=paid&sort=newest",
    );
    expect(
      screen.getByRole("link", {
        name: /ui.filters.remove .*price.free/,
      }),
    ).toHaveAttribute(
      "href",
      "/en/search?q=python&price=paid&company=acme&sort=newest",
    );
    expect(
      screen.getByRole("link", { name: "ui.filters.clear" }),
    ).toHaveAttribute("href", "/en/search?q=python&sort=newest");
  });
});

describe("facet groups that narrow the results (prompt 62 P1-23/P1-26)", () => {
  const rows = [
    { facet: "difficulty", value: "medium", count: 731 },
    { facet: "price", value: "free", count: 731 },
    { facet: "language", value: "unknown", count: 20 },
    { facet: "type", value: "book", count: 469 },
    { facet: "type", value: "resource", count: 258 },
    { facet: "type", value: "unknown", count: 4 },
    { facet: "topic", value: "system-design", count: 90 },
  ];

  it("hides one-value, unknown-only and unknown choices unless selected", () => {
    const groups = visibleFacetGroups({}, rows, 731);
    expect(groups.map((group) => group.key)).toEqual(["type", "topic"]);
    expect(groups[0]?.rows.map((row) => row.value)).toEqual([
      "book",
      "resource",
    ]);
    // One topic that only some results have still narrows them.
    expect(groups[1]?.rows).toHaveLength(1);
  });

  it("keeps a selected value removable even when the group would hide", () => {
    const groups = visibleFacetGroups(
      { price: ["free"], difficulty: ["unknown"] },
      [...rows, { facet: "difficulty", value: "unknown", count: 3 }],
      731,
    );
    const price = groups.find((group) => group.key === "price");
    const difficulty = groups.find((group) => group.key === "difficulty");
    expect(price?.rows.map((row) => row.value)).toEqual(["free"]);
    expect(difficulty?.rows.map((row) => row.value)).toEqual([
      "unknown",
      "medium",
    ]);
  });

  it("renders shared PkCheckbox rows with locale-formatted counts, siblings unchecked and visible", async () => {
    render(
      await FacetFilterRail({
        locale: "de",
        current: { type: ["book"] },
        facets: rows,
        total: 469,
        idPrefix: "rail",
      }),
    );
    expect(screen.queryByRole("group", { name: /groups.price/ })).toBeNull();
    expect(
      screen.queryByRole("group", { name: /groups.difficulty/ }),
    ).toBeNull();
    const book = screen.getByRole("checkbox", { name: /book/ });
    const resource = screen.getByRole("checkbox", { name: /resource/ });
    expect(book).toBeChecked();
    expect(resource).not.toBeChecked();
    expect(book.className).toBe(pkCheckboxClass);
    expect(book).toHaveAttribute("name", "type");
    // Counts use Intl formatting for the locale; the name carries the plural.
    // Prompt 64 P1-8: the figure on screen is CSS content of a hidden
    // span; the spoken label is the only text.
    expect(
      book.closest("label")?.querySelector("[data-count]"),
    ).toHaveAttribute("data-count", "469");
    expect(
      document.querySelector('input[value="system-design"]')?.closest("label"),
    ).toHaveTextContent('ui.filters.countLabel {"count":90}');
    expect(screen.queryByRole("checkbox", { name: /unknown/ })).toBeNull();
  });

  it("names each count once, so copied text never reads it twice (prompt 64 P1-8)", async () => {
    render(
      await FacetFilterRail({
        locale: "en",
        current: {},
        facets: [
          { facet: "type", value: "book", count: 424 },
          { facet: "type", value: "tool", count: 3 },
        ],
        total: 427,
        idPrefix: "rail",
      }),
    );
    const label = screen
      .getByRole("checkbox", { name: /book/ })
      .closest("label");
    expect(label?.textContent?.match(/424/g)).toHaveLength(1);
    expect(label?.querySelector("[data-count]")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("formats large counts with the locale's grouping", async () => {
    render(
      await FacetFilterRail({
        locale: "de",
        current: {},
        facets: [
          { facet: "type", value: "book", count: 1234 },
          { facet: "type", value: "tool", count: 3 },
        ],
        total: 1237,
        idPrefix: "rail",
      }),
    );
    expect(
      screen
        .getByRole("checkbox", { name: /book/ })
        .closest("label")
        ?.querySelector("[data-count]"),
    ).toHaveAttribute("data-count", "1.234");
  });

  it("renders nothing when no group can narrow the results (RTL locale)", async () => {
    const out = await FacetFilterRail({
      locale: "ar",
      current: {},
      facets: rows.filter(
        (row) => row.facet !== "type" && row.facet !== "topic",
      ),
      total: 731,
      idPrefix: "rail",
    });
    expect(out).toBeNull();
  });

  it("shows pending feedback on the results as soon as a box changes", async () => {
    vi.useFakeTimers();
    // An earlier test left a navigation "in flight" in the shared store.
    finishRouteProgress();
    function Probe() {
      return (
        <span data-testid="active">{String(useRouteProgressActive())}</span>
      );
    }
    render(
      <div dir="rtl">
        {
          await FacetFilterRail({
            locale: "ar",
            current: {},
            facets: [
              { facet: "type", value: "book", count: 2 },
              { facet: "type", value: "course", count: 1 },
            ],
            total: 3,
            idPrefix: "rail",
          })
        }
        <PendingRegion>
          <ul aria-label="results" />
        </PendingRegion>
        <Probe />
      </div>,
    );
    const form = screen.getByRole("form") as HTMLFormElement;
    form.requestSubmit = vi.fn();
    const region = document.querySelector("[data-pk-pending]");
    expect(region).toHaveAttribute("data-pk-pending", "false");
    const status = document.querySelector("[data-pk-facets-status]");
    // The status line keeps its height while empty, so nothing moves.
    expect(status).toHaveClass("min-h-5");
    expect(status).toHaveTextContent("");
    fireEvent.click(screen.getByRole("checkbox", { name: /course/ }));
    expect(region).toHaveAttribute("data-pk-pending", "true");
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("active")).toHaveTextContent("true");
    expect(status).toHaveTextContent("search.facetsUpdating");
    act(() => vi.advanceTimersByTime(400));
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
    // A back/forward-cache restore clears the pending line.
    act(() => {
      const event = new Event("pageshow") as PageTransitionEvent;
      Object.defineProperty(event, "persisted", { value: true });
      window.dispatchEvent(event);
      finishRouteProgress();
      vi.advanceTimersByTime(300);
    });
    expect(status).toHaveTextContent("");
    expect(region).toHaveAttribute("data-pk-pending", "false");
    vi.useRealTimers();
  });
});

describe("facet groups shown in full (prompt 70 P1-1)", () => {
  it("renders every row of an expanded group and links back to the short list", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      facet: "company",
      value: `company-${i}`,
      count: 8 - i,
    }));
    render(
      await FacetFilterRail({
        locale: "en",
        current: {},
        facets: rows,
        total: 100,
        idPrefix: "rail",
        expanded: ["company"],
      }),
    );
    expect(screen.getAllByRole("checkbox")).toHaveLength(8);
    expect(
      screen.getByRole("link", { name: "search.showLess" }),
    ).toHaveAttribute("href", "/en/search#rail-company-legend");
  });

  it("always shows every selected value, even past the first five", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({
      facet: "company",
      value: `company-${i}`,
      count: 8 - i,
    }));
    const selected = rows.slice(0, 7).map((row) => row.value);
    render(
      await FacetFilterRail({
        locale: "en",
        current: { company: selected },
        facets: rows,
        total: 100,
        idPrefix: "rail",
      }),
    );
    expect(
      screen
        .getAllByRole("checkbox")
        .filter((box) => (box as HTMLInputElement).checked),
    ).toHaveLength(7);
  });
});
