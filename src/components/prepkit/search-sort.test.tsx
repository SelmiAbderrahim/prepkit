import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SEARCH_ANNOUNCE_KEY } from "./facet-form-enhancer";
import { SearchSort } from "./search-sort";

const labels = {
  label: "Sort by",
  apply: "Apply sort",
  relevance: "Relevance",
  newest: "Newest",
  checked: "Recently checked",
  difficulty_asc: "Easiest first",
  difficulty_desc: "Hardest first",
  free_first: "Free first",
};

afterEach(() => vi.unstubAllGlobals());

describe("search sorting (prompt 61 P3.6)", () => {
  it("offers six sorts and loads the first sorted page as a document navigation", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    render(
      <SearchSort
        locale="ar"
        current={{
          q: "system design",
          type: ["article", "book"],
          sort: "newest",
          page: 4,
        }}
        labels={labels}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Sort by" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Relevance",
      "Newest",
      "Easiest first",
      "Hardest first",
      "Free first",
      "Recently checked",
    ]);
    fireEvent.change(select, { target: { value: "difficulty_asc" } });
    expect(assign).toHaveBeenCalledWith(
      "/ar/search?q=system+design&type=article&type=book&sort=difficulty_asc",
    );
    expect(sessionStorage.getItem(SEARCH_ANNOUNCE_KEY)).toBe("1");
    const form = select.closest("form");
    expect(form).toHaveAttribute("method", "get");
    expect(form?.querySelectorAll('input[name="type"]')).toHaveLength(2);
    expect(form?.querySelector('[name="cursor"], [name="page"]')).toBeNull();
  });

  it("explains a disabled sort instead of hiding it", () => {
    render(
      <SearchSort
        locale="en"
        current={{}}
        labels={labels}
        disabledReason="Roadmaps are listed by title"
      />,
    );
    const select = screen.getByRole("combobox", { name: "Sort by" });
    expect(select).toBeDisabled();
    expect(select).toHaveAccessibleDescription("Roadmaps are listed by title");
  });
});

describe("sorts that cannot apply (prompt 70 P2-6)", () => {
  it("disables the difficulty sorts with a visible, linked reason", () => {
    render(
      <SearchSort
        locale="en"
        current={{ type: ["article"] }}
        labels={labels}
        unavailable={{
          sorts: ["difficulty_asc", "difficulty_desc"],
          reason: "No difficulty here",
        }}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Sort by" });
    expect(select).toBeEnabled();
    expect(select).toHaveAccessibleDescription("No difficulty here");
    for (const value of ["difficulty_asc", "difficulty_desc"])
      expect(select.querySelector(`option[value="${value}"]`)).toBeDisabled();
    expect(select.querySelector('option[value="newest"]')).toBeEnabled();
  });

  it("keeps a difficulty sort that is already chosen selectable", () => {
    render(
      <SearchSort
        locale="en"
        current={{ sort: "difficulty_desc" }}
        labels={labels}
        unavailable={{
          sorts: ["difficulty_asc", "difficulty_desc"],
          reason: "No difficulty here",
        }}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Sort by" });
    expect(
      select.querySelector('option[value="difficulty_desc"]'),
    ).toBeEnabled();
    expect(
      select.querySelector('option[value="difficulty_asc"]'),
    ).toBeDisabled();
  });
});
