import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MemberSidebar, SidebarTip } from "./member-sidebar";

const KEY = "pk-sidebar-collapsed";

function setDesktop(matches: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}

function clearCookie() {
  document.cookie = `${KEY}=; Max-Age=0; Path=/`;
}

function renderSidebar(initialCollapsed = false, dir: "ltr" | "rtl" = "ltr") {
  return render(
    <MemberSidebar
      initialCollapsed={initialCollapsed}
      dir={dir}
      brand={<span>brand</span>}
      collapseLabel="Collapse sidebar"
      expandLabel="Expand sidebar"
    >
      <SidebarTip label="Saved">
        <a href="/en/member/saved">
          <span>Saved</span>
        </a>
      </SidebarTip>
      <textarea aria-label="draft" />
    </MemberSidebar>,
  );
}

const aside = () => document.querySelector("aside") as HTMLElement;

describe("MemberSidebar", () => {
  beforeEach(() => {
    setDesktop(true);
    localStorage.clear();
    clearCookie();
  });
  afterEach(clearCookie);

  it("renders the server-chosen width without waiting for the client", () => {
    renderSidebar(true);
    expect(aside()).toHaveAttribute("data-collapsed", "true");
    expect(aside()).toHaveClass("w-[72px]");
    const toggle = screen.getByRole("button", { name: "Expand sidebar" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", aside().id);
  });

  it("toggles on click and stores the choice in a cookie and localStorage", () => {
    renderSidebar();
    expect(aside()).toHaveClass("w-64");
    expect(document.cookie).not.toContain(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(aside()).toHaveAttribute("data-collapsed", "true");
    expect(document.cookie).toContain(`${KEY}=1`);
    expect(localStorage.getItem(KEY)).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(document.cookie).toContain(`${KEY}=0`);
    expect(localStorage.getItem(KEY)).toBe("0");
  });

  it("toggles with Ctrl+B and Cmd+B on desktop, not inside text fields", () => {
    renderSidebar();
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(aside()).toHaveAttribute("data-collapsed", "true");
    fireEvent.keyDown(window, { key: "B", metaKey: true });
    expect(aside()).toHaveAttribute("data-collapsed", "false");
    fireEvent.keyDown(screen.getByLabelText("draft"), {
      key: "b",
      ctrlKey: true,
    });
    expect(aside()).toHaveAttribute("data-collapsed", "false");
    setDesktop(false);
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(aside()).toHaveAttribute("data-collapsed", "false");
  });

  it("restores the localStorage choice when the cookie is missing", () => {
    localStorage.setItem(KEY, "1");
    renderSidebar();
    expect(aside()).toHaveAttribute("data-collapsed", "true");
    expect(document.cookie).toContain(`${KEY}=1`);
  });

  it("keeps working when storage throws", () => {
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(document.cookie).toContain(`${KEY}=1`);
    spy.mockRestore();
  });

  it("names icon-only links and shows tips only while collapsed (P2-10)", () => {
    const { unmount } = renderSidebar(false);
    const link = screen.getByRole("link");
    expect(link).not.toHaveAttribute("aria-label");
    act(() => link.focus());
    expect(document.querySelector("[data-pk-portal]")).toBeNull();
    unmount();

    renderSidebar(true);
    const collapsed = screen.getByRole("link", { name: "Saved" });
    expect(collapsed).toHaveAttribute("aria-label", "Saved");
    // The toggle is icon-only too and keeps its own name.
    expect(
      screen.getByRole("button", { name: "Expand sidebar" }),
    ).toHaveAttribute("aria-label", "Expand sidebar");
    act(() => collapsed.focus());
    const tip = document.querySelector("[data-pk-portal]") as HTMLElement;
    expect(tip).toHaveTextContent("Saved");
    expect(tip).not.toHaveAttribute("hidden");
    // The visible form of the name, not a second description.
    expect(tip).toHaveAttribute("aria-hidden", "true");
    expect(collapsed.getAttribute("aria-describedby") ?? "").not.toContain(
      tip.id,
    );
    // Portalled out of the clipped, scrolling rail.
    expect(aside().contains(tip)).toBe(false);
    expect(tip.parentElement).toBe(document.body);
    expect(tip.style.position).toBe("fixed");
    act(() => collapsed.blur());
    expect(document.querySelector("[data-pk-portal]")).toBeNull();
  });

  it("places the tip at the inline end of the rail, mirrored in RTL (P2-10)", () => {
    const rect = {
      top: 100,
      bottom: 144,
      left: 14,
      right: 58,
      width: 44,
      height: 44,
      x: 14,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect;
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(rect);
    try {
      const ltr = renderSidebar(true);
      act(() => screen.getByRole("link", { name: "Saved" }).focus());
      let tip = document.querySelector("[data-pk-portal]") as HTMLElement;
      expect(tip.style.left).toBe("78px");
      expect(tip.style.top).toBe("122px");
      expect(tip.style.right).toBe("");
      ltr.unmount();

      renderSidebar(true, "rtl");
      const link = screen.getByRole("link", { name: "Saved" });
      // The tip reads the trigger's computed direction.
      (link.parentElement as HTMLElement).style.direction = "rtl";
      act(() => link.focus());
      tip = document.querySelector("[data-pk-portal]") as HTMLElement;
      expect(tip.style.left).toBe("");
      expect(tip.style.right).toBe(
        `${document.documentElement.clientWidth - 14 + 20}px`,
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("closes the tip when the rail scrolls or Escape is pressed (P2-10)", () => {
    renderSidebar(true);
    const link = screen.getByRole("link", { name: "Saved" });
    act(() => link.focus());
    expect(document.querySelector("[data-pk-portal]")).not.toBeNull();
    act(() => {
      aside().dispatchEvent(new Event("scroll"));
    });
    expect(document.querySelector("[data-pk-portal]")).toBeNull();
    act(() => link.blur());
    act(() => link.focus());
    expect(document.querySelector("[data-pk-portal]")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector("[data-pk-portal]")).toBeNull();
  });

  it("keeps the focused control mounted across a toggle", () => {
    renderSidebar(true);
    const link = screen.getByRole("link", { name: "Saved" });
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(screen.getByRole("link")).toBe(link);
    expect(link).not.toHaveAttribute("aria-label");
  });

  it("renders a tip's child untouched outside the sidebar", () => {
    render(
      <SidebarTip label="Saved">
        <a href="/x">Saved</a>
      </SidebarTip>,
    );
    expect(screen.getByRole("link", { name: "Saved" })).toBeVisible();
  });
});
