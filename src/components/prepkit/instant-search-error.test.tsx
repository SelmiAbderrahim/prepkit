import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}.${key}`,
}));
vi.mock("./instant-search-results", () => {
  throw new Error("synthetic chunk failure");
});

import { InstantSearch } from "./instant-search";

describe("InstantSearch chunk recovery", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("offers a retry that starts a fresh dynamic import", async () => {
    render(
      <InstantSearch>
        <label>
          Search
          <input name="q" />
        </label>
      </InstantSearch>,
    );
    fireEvent.input(screen.getByRole("combobox"), {
      target: { value: "graph" },
    });
    await act(async () => vi.advanceTimersByTime(250));
    await act(async () => Promise.resolve());
    expect(screen.getByRole("status")).toHaveTextContent("errorTitle");
    fireEvent.click(screen.getByRole("button", { name: /retry/ }));
    expect(screen.getByRole("status")).toHaveTextContent("loading");
  });
});
