import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClampedText } from "./clamped-text";

type Callback = () => void;

describe("ClampedText (prompt 66 5.2)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubObserver() {
    const callbacks: Callback[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: Callback) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    return callbacks;
  }

  function sized(scrollHeight: number, clientHeight: number) {
    const text = document.querySelector(
      "[data-pk-card-summary]",
    ) as HTMLElement;
    Object.defineProperty(text, "scrollHeight", {
      value: scrollHeight,
      configurable: true,
    });
    Object.defineProperty(text, "clientHeight", {
      value: clientHeight,
      configurable: true,
    });
  }

  it("keeps the full text in the markup and shows the control only once the observer finds it cut", () => {
    const callbacks = stubObserver();
    render(
      <ClampedText moreLabel="Show more" lessLabel="Show less">
        A long summary.
      </ClampedText>,
    );
    expect(screen.getByText("A long summary.")).toBeInTheDocument();
    // No synchronous measurement: nothing shows before the observer runs.
    expect(screen.queryByRole("button")).toBeNull();
    sized(120, 72);
    act(() => {
      for (const callback of callbacks) callback();
    });
    const more = screen.getByRole("button", { name: "Show more" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("shows no control when nothing is cut", () => {
    const callbacks = stubObserver();
    render(
      <ClampedText moreLabel="Show more" lessLabel="Show less">
        Short.
      </ClampedText>,
    );
    sized(40, 40);
    act(() => {
      for (const callback of callbacks) callback();
    });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
