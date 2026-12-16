import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ar from "../../../messages/ar.json" with { type: "json" };
import en from "../../../messages/en.json" with { type: "json" };
import { PkPopover, PkTooltip, portalPosition } from "./tooltip";

const catalogs = { en, ar } as const;

function withIntl(locale: keyof typeof catalogs, ui: React.ReactNode) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={catalogs[locale] as unknown as Record<string, string>}
    >
      <div dir={locale === "ar" ? "rtl" : "ltr"}>{ui}</div>
    </NextIntlClientProvider>
  );
}

/** A pointer event with `pointerType` set, whether or not jsdom has PointerEvent. */
function pointer(
  target: Element,
  type: "pointerdown" | "pointerenter" | "pointerleave",
  pointerType: "mouse" | "touch",
) {
  // React derives enter and leave from bubbling over and out events.
  const dom = { pointerenter: "pointerover", pointerleave: "pointerout" }[
    type as "pointerenter" | "pointerleave"
  ];
  const event = new MouseEvent(dom ?? type, {
    bubbles: true,
    relatedTarget: type === "pointerdown" ? null : document.body,
  });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  act(() => {
    target.dispatchEvent(event);
  });
}

function tooltip() {
  render(
    withIntl(
      "en",
      <>
        <PkTooltip content="Resets at midnight UTC">
          <button type="button">Quota</button>
        </PkTooltip>
        <button type="button">Elsewhere</button>
      </>,
    ),
  );
  const trigger = screen.getByRole("button", { name: "Quota" });
  const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
  return { trigger, tip };
}

describe("PkTooltip (prompt 62 SF.3)", () => {
  it("is always the trigger's description, hidden until opened", () => {
    const { trigger, tip } = tooltip();
    expect(tip).not.toBeVisible();
    expect(trigger.getAttribute("aria-describedby")).toBe(tip.id);
    expect(trigger).toHaveAccessibleDescription("Resets at midnight UTC");
  });

  it("server-renders the hidden description", () => {
    const html = renderToString(
      withIntl(
        "en",
        <PkTooltip content="Help">
          <button type="button">i</button>
        </PkTooltip>,
      ),
    );
    expect(html).toMatch(/role="tooltip"[^>]*hidden/);
  });

  it("opens on mouse hover and closes on mouse leave", () => {
    const { trigger, tip } = tooltip();
    pointer(trigger, "pointerenter", "mouse");
    expect(tip).toBeVisible();
    pointer(trigger, "pointerleave", "mouse");
    expect(tip).not.toBeVisible();
  });

  it("opens on keyboard focus and closes on blur", () => {
    const { trigger, tip } = tooltip();
    act(() => trigger.focus());
    expect(tip).toBeVisible();
    act(() => trigger.blur());
    expect(tip).not.toBeVisible();
  });

  it("closes on Escape", () => {
    const { trigger, tip } = tooltip();
    act(() => trigger.focus());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(tip).not.toBeVisible();
  });

  it("toggles on tap and closes on a tap elsewhere, so it never sticks", () => {
    const { trigger, tip } = tooltip();
    // Touch also fires pointerenter and focus; neither opens it alone.
    pointer(trigger, "pointerenter", "touch");
    pointer(trigger, "pointerdown", "touch");
    act(() => trigger.focus());
    expect(tip).not.toBeVisible();
    fireEvent.click(trigger);
    expect(tip).toBeVisible();
    pointer(
      screen.getByRole("button", { name: "Elsewhere" }),
      "pointerdown",
      "touch",
    );
    expect(tip).not.toBeVisible();
    // A second tap on the trigger closes an open tip.
    pointer(trigger, "pointerdown", "touch");
    fireEvent.click(trigger);
    expect(tip).toBeVisible();
    pointer(trigger, "pointerdown", "touch");
    fireEvent.click(trigger);
    expect(tip).not.toBeVisible();
  });

  it("keeps a mouse click from closing a hovered tip", () => {
    const { trigger, tip } = tooltip();
    pointer(trigger, "pointerenter", "mouse");
    pointer(trigger, "pointerdown", "mouse");
    fireEvent.click(trigger);
    expect(tip).toBeVisible();
  });

  it("keeps the child's own description and handlers", () => {
    let clicks = 0;
    render(
      <PkTooltip content="More">
        <button
          type="button"
          aria-describedby="own"
          onClick={() => {
            clicks += 1;
          }}
        >
          x
        </button>
      </PkTooltip>,
    );
    const trigger = screen.getByRole("button");
    expect(trigger.getAttribute("aria-describedby")?.split(" ")[0]).toBe("own");
    fireEvent.click(trigger);
    expect(clicks).toBe(1);
  });

  it("places start and end sides with logical properties for RTL", () => {
    render(
      withIntl(
        "ar",
        <PkTooltip content="مساعدة" side="end">
          <button type="button">؟</button>
        </PkTooltip>,
      ),
    );
    const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tip.dataset.side).toBe("end");
    expect(tip.className).toContain("start-full");
    expect(tip.className).toContain("ms-2");
    expect(tip.className).not.toMatch(/\b(left|right|ml|mr)-/);
  });
});

describe("PkTooltip portal, label and disabled modes (prompt 62 P2-10)", () => {
  const rect = {
    top: 100,
    bottom: 140,
    left: 20,
    right: 60,
    width: 40,
    height: 40,
  };
  const viewport = { width: 1000, height: 800 };

  it("positions a portalled tip beside its trigger by logical side", () => {
    expect(portalPosition(rect, "end", false, viewport)).toEqual({
      top: 120,
      left: 68,
      transform: "translateY(-50%)",
    });
    expect(portalPosition(rect, "end", true, viewport)).toEqual({
      top: 120,
      right: 988,
      transform: "translateY(-50%)",
    });
    expect(portalPosition(rect, "start", false, viewport)).toEqual({
      top: 120,
      right: 988,
      transform: "translateY(-50%)",
    });
    expect(portalPosition(rect, "start", true, viewport)).toEqual({
      top: 120,
      left: 68,
      transform: "translateY(-50%)",
    });
    expect(portalPosition(rect, "top", false, viewport)).toMatchObject({
      bottom: 708,
      left: 40,
    });
    expect(portalPosition(rect, "bottom", true, viewport)).toMatchObject({
      top: 148,
      left: 40,
    });
  });

  it("keeps a description tip in the DOM from mount, in the body", () => {
    render(
      withIntl(
        "en",
        <PkTooltip content="Resets at midnight UTC" portal>
          <button type="button">Quota</button>
        </PkTooltip>,
      ),
    );
    const tip = document.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tip.parentElement).toBe(document.body);
    expect(tip).toHaveAttribute("hidden");
    expect(
      screen.getByRole("button", { name: "Quota" }),
    ).toHaveAccessibleDescription("Resets at midnight UTC");
  });

  it("as a label, shows only while open and never duplicates the name", () => {
    render(
      withIntl(
        "en",
        <PkTooltip content="Saved" portal label>
          <a href="/saved" aria-label="Saved">
            *
          </a>
        </PkTooltip>,
      ),
    );
    const link = screen.getByRole("link", { name: "Saved" });
    expect(document.querySelector("[data-pk-portal]")).toBeNull();
    act(() => link.focus());
    const tip = document.querySelector("[data-pk-portal]") as HTMLElement;
    expect(tip).toHaveTextContent("Saved");
    expect(tip).toHaveAttribute("aria-hidden", "true");
    expect(tip).not.toHaveAttribute("role");
    expect(link).not.toHaveAttribute("aria-describedby");
  });

  it("stays closed while disabled", () => {
    render(
      withIntl(
        "en",
        <PkTooltip content="Help" disabled>
          <button type="button">Quota</button>
        </PkTooltip>,
      ),
    );
    act(() => screen.getByRole("button", { name: "Quota" }).focus());
    expect(document.querySelector('[role="tooltip"]')).toHaveAttribute(
      "hidden",
    );
  });
});

describe("PkPopover (prompt 62 SF.3)", () => {
  function popover(locale: keyof typeof catalogs = "en") {
    render(
      withIntl(
        locale,
        <>
          <PkPopover trigger="Details" title="Source details">
            <a href="/license">License</a>
          </PkPopover>
          <button type="button">Outside</button>
        </>,
      ),
    );
    const trigger = screen.getByRole("button", { name: "Details" });
    const panel = document.getElementById(
      trigger.getAttribute("aria-controls") ?? "",
    ) as HTMLElement;
    return { trigger, panel };
  }

  it("wires aria-expanded and aria-controls to a named dialog", () => {
    const { trigger, panel } = popover();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("role", "dialog");
    expect(panel).not.toBeVisible();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("dialog", { name: "Source details" }),
    ).toBeVisible();
  });

  it("toggles closed on a second click", () => {
    const { trigger, panel } = popover();
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(panel).not.toBeVisible();
  });

  it("closes on Escape and returns focus to the trigger", () => {
    const { trigger, panel } = popover();
    fireEvent.click(trigger);
    act(() => screen.getByRole("link", { name: "License" }).focus());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel).not.toBeVisible();
    expect(trigger).toHaveFocus();
  });

  it("closes from its localized close button", () => {
    const { trigger, panel } = popover("ar");
    fireEvent.click(trigger);
    fireEvent.click(
      screen.getByRole("button", { name: ar.prepkit.ui.popover.close }),
    );
    expect(panel).not.toBeVisible();
    expect(trigger).toHaveFocus();
  });

  it("closes on a press outside and when focus leaves it", () => {
    const { trigger, panel } = popover();
    fireEvent.click(trigger);
    pointer(
      screen.getByRole("button", { name: "Outside" }),
      "pointerdown",
      "mouse",
    );
    expect(panel).not.toBeVisible();
    fireEvent.click(trigger);
    fireEvent.blur(trigger, {
      relatedTarget: screen.getByRole("button", { name: "Outside" }),
    });
    expect(panel).not.toBeVisible();
  });

  it("stays open while focus moves inside the panel", () => {
    const { trigger, panel } = popover();
    fireEvent.click(trigger);
    fireEvent.blur(trigger, {
      relatedTarget: screen.getByRole("link", { name: "License" }),
    });
    expect(panel).toBeVisible();
  });
});
