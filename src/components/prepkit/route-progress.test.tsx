import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/en/search", query: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.query),
}));

import {
  PendingRegion,
  ROUTE_PROGRESS_TIMEOUT_MS,
  RouteProgress,
  finishRouteProgress,
  startRouteProgress,
} from "./route-progress";

function bar() {
  return document.querySelector("[data-pk-route-progress]") as HTMLElement;
}

function clickLink(href: string, init: MouseEventInit = {}, target?: string) {
  const link = document.createElement("a");
  link.href = href;
  if (target) link.target = target;
  link.textContent = "go";
  // Like next/link: the page handles the click itself.
  link.addEventListener("click", (event) => event.preventDefault());
  document.body.append(link);
  act(() => {
    link.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
    );
  });
  link.remove();
}

beforeEach(() => {
  vi.useFakeTimers();
  nav.pathname = "/en/search";
  nav.query = "";
  window.history.replaceState(null, "", "/en/search");
});

afterEach(() => {
  act(() => {
    finishRouteProgress();
    vi.advanceTimersByTime(1_000);
  });
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("RouteProgress", () => {
  it("is hidden and not announced while idle", () => {
    render(<RouteProgress label="Loading this page" />);
    expect(bar().dataset.pkRouteProgress).toBe("idle");
    expect(bar().getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("progressbar")).toBeNull();
    // Fixed and pointer-transparent: never shifts layout or eats clicks.
    expect(bar().className).toMatch(/\bfixed\b/);
    expect(bar().className).toMatch(/pointer-events-none/);
    expect(bar().className).toMatch(/inset-x-0/);
  });

  it("shows synchronously, well within 100 ms, on a same-origin link click", () => {
    render(<RouteProgress label="Loading this page" />);
    const started = performance.now();
    clickLink("/en/listings/neetcode");
    expect(bar().dataset.pkRouteProgress).toBe("loading");
    expect(performance.now() - started).toBeLessThan(100);
    expect(
      screen.getByRole("progressbar", { name: "Loading this page" }),
    ).toBeTruthy();
  });

  it("paints the bar before React renders the new phase", () => {
    render(<RouteProgress label="Loading this page" />);
    // Outside act(): React has not re-rendered yet, the DOM already shows it.
    startRouteProgress();
    expect(bar().dataset.pkRouteProgress).toBe("loading");
    expect(bar().className).toMatch(/\bvisible\b/);
    expect(bar().className).not.toMatch(/\binvisible\b/);
    act(() => {
      finishRouteProgress();
      vi.advanceTimersByTime(1_000);
    });
    expect(bar().dataset.pkRouteProgress).toBe("idle");
    expect(bar().className).toMatch(/\binvisible\b/);
  });

  it("ignores clicks that do not change the page", () => {
    render(<RouteProgress label="Loading this page" />);
    clickLink("https://example.com/elsewhere");
    clickLink("/en/listings/a", { metaKey: true });
    clickLink("/en/listings/a", { button: 1 });
    clickLink("/en/listings/a", {}, "_blank");
    clickLink("/en/search#results");
    expect(bar().dataset.pkRouteProgress).toBe("idle");
  });

  it("starts on a GET form submit the page did not handle itself", () => {
    render(<RouteProgress label="Loading this page" />);
    const form = document.createElement("form");
    form.method = "get";
    form.action = "/en/search";
    document.body.append(form);
    act(() => {
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(bar().dataset.pkRouteProgress).toBe("loading");
  });

  it("ignores POST forms and forms a component prevented", () => {
    render(<RouteProgress label="Loading this page" />);
    const post = document.createElement("form");
    post.method = "post";
    post.action = "/en/search";
    const handled = document.createElement("form");
    handled.method = "get";
    handled.addEventListener("submit", (event) => event.preventDefault());
    document.body.append(post, handled);
    act(() => {
      for (const form of [post, handled])
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    expect(bar().dataset.pkRouteProgress).toBe("idle");
  });

  it("completes when the URL changes and then hides", () => {
    const view = render(<RouteProgress label="Loading this page" />);
    clickLink("/en/search?type=tool");
    expect(bar().dataset.pkRouteProgress).toBe("loading");
    nav.query = "type=tool";
    view.rerender(<RouteProgress label="Loading this page" />);
    expect(bar().dataset.pkRouteProgress).toBe("done");
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(bar().dataset.pkRouteProgress).toBe("idle");
  });

  it("gives up after the safety timeout", () => {
    render(<RouteProgress label="Loading this page" />);
    act(() => startRouteProgress());
    expect(bar().dataset.pkRouteProgress).toBe("loading");
    act(() => {
      vi.advanceTimersByTime(ROUTE_PROGRESS_TIMEOUT_MS + 300);
    });
    expect(bar().dataset.pkRouteProgress).toBe("idle");
  });
});

describe("PendingRegion", () => {
  it("marks server results busy while a navigation is in flight", () => {
    render(
      <PendingRegion>
        <ul>
          <li>result</li>
        </ul>
      </PendingRegion>,
    );
    const region = screen.getByRole("list").parentElement as HTMLElement;
    expect(region.dataset.pkPending).toBe("false");
    expect(region.hasAttribute("aria-busy")).toBe(false);
    act(() => startRouteProgress());
    expect(region.dataset.pkPending).toBe("true");
    expect(region.getAttribute("aria-busy")).toBe("true");
    act(() => finishRouteProgress());
    expect(region.dataset.pkPending).toBe("false");
  });
});
