import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => `t:${key}`,
}));

vi.mock("./detail/favorite-toggle", () => ({
  FavoriteToggle: ({ targetId }: { targetId: string }) => (
    <button type="button" data-real-toggle>
      real {targetId}
    </button>
  ),
}));

import { LazyFavoriteToggle } from "./detail/lazy-favorite-toggle";
import { FacetFormEnhancer } from "./facet-form-enhancer";
import { ClientButton, useHydrated } from "./hydration";

function Probe() {
  return <span data-testid="probe">{useHydrated() ? "yes" : "no"}</span>;
}

afterEach(() => {
  document.body.innerHTML = "";
  window.sessionStorage.clear();
});

describe("useHydrated", () => {
  it("is false in the server render and true after mount", () => {
    expect(renderToString(<Probe />)).toContain(">no<");
    render(<Probe />);
    expect(screen.getByTestId("probe").textContent).toBe("yes");
  });
});

describe("ClientButton (disabled until hydrated)", () => {
  it("server-renders disabled and busy so an early click is visibly refused", () => {
    const html = renderToString(
      <ClientButton aria-label="Toggle theme">x</ClientButton>,
    );
    const host = document.createElement("div");
    host.innerHTML = html;
    const button = host.querySelector("button");
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("aria-busy")).toBe("true");
    expect(button?.getAttribute("data-pk-hydration-gate")).toBe("pending");
    // Prompt 70 P1-1: the busy dimming is the `.pk-disabled` rule.
    expect(button?.className.split(" ")).toContain("pk-disabled");
  });

  it("enables after hydration and the first click then runs", async () => {
    const onClick = vi.fn();
    const ui = (
      <ClientButton aria-label="Collapse sidebar" onClick={onClick}>
        x
      </ClientButton>
    );
    const host = document.createElement("div");
    host.innerHTML = renderToString(ui);
    document.body.append(host);
    const button = host.querySelector("button") as HTMLButtonElement;
    // Before hydration nothing is attached and the control is disabled.
    button.click();
    expect(onClick).not.toHaveBeenCalled();
    await act(async () => {
      hydrateRoot(host, ui);
    });
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(button.getAttribute("data-pk-hydration-gate")).toBe("ready");
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("stays disabled and busy while the caller is busy after hydration", () => {
    render(<ClientButton busy>Get my report</ClientButton>);
    const button = screen.getByRole("button", { name: "Get my report" });
    expect(button).toBeDisabled();
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("keeps a caller's own disabled state", () => {
    render(<ClientButton disabled>Save</ClientButton>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    expect(button.hasAttribute("aria-busy")).toBe(false);
  });
});

describe("FacetFormEnhancer replays a box ticked before hydration", () => {
  function mountForm(checkedBeforeHydration: boolean) {
    document.body.innerHTML = `
      <form id="rail-facets" method="get" action="/en/search">
        <input id="rail-type-tool" type="checkbox" name="type" value="tool">
      </form>`;
    const box = document.getElementById("rail-type-tool") as HTMLInputElement;
    if (checkedBeforeHydration) box.checked = true;
    const form = document.getElementById("rail-facets") as HTMLFormElement;
    const submit = vi.fn();
    form.requestSubmit = submit;
    return { box, submit };
  }

  it("submits once on mount when the form differs from its defaults", () => {
    const { submit } = mountForm(true);
    render(
      <FacetFormEnhancer
        formId="rail-facets"
        applyLabel="Apply"
        updatingLabel="Updating results"
      />,
    );
    expect(submit).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem("prepkit.search.facetFocus")).toBe(
      "rail-type-tool",
    );
    expect(screen.getByRole("status").textContent).toBe("Updating results");
  });

  it("does nothing on mount when nothing changed", () => {
    const { submit, box } = mountForm(false);
    render(
      <FacetFormEnhancer
        formId="rail-facets"
        applyLabel="Apply"
        updatingLabel="Updating results"
      />,
    );
    expect(submit).not.toHaveBeenCalled();
    vi.useFakeTimers();
    try {
      fireEvent.click(box);
      vi.advanceTimersByTime(400);
      expect(submit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("LazyFavoriteToggle (result-list split)", () => {
  const props = {
    locale: "en" as const,
    targetType: "listing" as const,
    targetId: "l1",
    title: "Grind 75",
  };

  it("server-renders a disabled, busy placeholder with the save name", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(<LazyFavoriteToggle {...props} />);
    const button = host.querySelector("button");
    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute("aria-busy")).toBe("true");
    expect(button?.textContent).toContain("t:save");
    expect(button?.textContent).toContain("Grind 75");
    expect(host.querySelector("[data-real-toggle]")).toBeNull();
  });

  it("loads the real toggle once the browser is idle after hydration", async () => {
    render(<LazyFavoriteToggle {...props} />);
    expect(document.querySelector("[data-pk-favorite-placeholder]")).not.toBe(
      null,
    );
    expect(await screen.findByText("real l1")).toBeTruthy();
    expect(document.querySelector("[data-pk-favorite-placeholder]")).toBe(null);
  });
});
