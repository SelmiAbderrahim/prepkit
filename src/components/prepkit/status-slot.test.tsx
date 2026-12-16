import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ar from "../../../messages/ar.json" with { type: "json" };
import en from "../../../messages/en.json" with { type: "json" };
import { type PkSaveState, PkStatusSlot } from "./status-slot";

const catalogs = { en, ar } as const;

function slot(
  state: PkSaveState,
  locale: keyof typeof catalogs = "en",
  props: { errorMessage?: string; savedMessage?: string; wrap?: boolean } = {},
) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={catalogs[locale] as unknown as Record<string, string>}
    >
      <div dir={locale === "ar" ? "rtl" : "ltr"}>
        <PkStatusSlot state={state} {...props} />
      </div>
    </NextIntlClientProvider>
  );
}

const visibleText = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>(
      '[data-pk-status-slot] > :not([aria-hidden="true"])',
    ),
  )
    .map((node) => node.textContent)
    .join("");

describe("PkStatusSlot (prompt 62 SF.11)", () => {
  it("keeps both live regions in the server HTML while idle", () => {
    const html = renderToString(slot("idle"));
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('role="alert"');
  });

  it("announces saving and saved politely", () => {
    const { container, rerender } = render(slot("idle"));
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    rerender(slot("saving"));
    expect(status).toHaveTextContent(en.prepkit.ui.status.saving);
    rerender(slot("saved"));
    expect(status).toHaveTextContent(en.prepkit.ui.status.saved);
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    expect(visibleText(container)).toBe(en.prepkit.ui.status.saved);
  });

  it("uses an alert for errors, with an optional specific message", () => {
    const { rerender } = render(slot("error"));
    expect(screen.getByRole("alert")).toHaveTextContent(
      en.prepkit.ui.status.error,
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    rerender(slot("error", "en", { errorMessage: "You are offline" }));
    expect(screen.getByRole("alert")).toHaveTextContent("You are offline");
  });

  it("reserves the same space in every state, so nothing shifts", () => {
    const sizers = (state: PkSaveState) => {
      const { container, unmount } = render(slot(state));
      const hidden = Array.from(
        container.querySelectorAll(
          '[data-pk-status-slot] > [aria-hidden="true"]',
        ),
      ).map((node) => `${node.className}|${node.textContent}`);
      const root = container.querySelector("[data-pk-status-slot]");
      const frame = root?.className;
      unmount();
      return { hidden, frame };
    };
    const idle = sizers("idle");
    expect(idle.hidden).toHaveLength(3);
    for (const state of ["saving", "saved", "error"] as const)
      expect(sizers(state)).toEqual(idle);
    expect(idle.frame).toContain("inline-grid");
    expect(idle.frame).toContain("min-h-6");
    for (const line of idle.hidden) expect(line).toContain("invisible");
  });

  it("lets a long message wrap while still reserving the largest label (P2-6)", () => {
    const message =
      "You seem to be offline. Your changes weren't saved, so try again.";
    const cells = (state: PkSaveState) => {
      const { container, unmount } = render(
        slot(state, "en", { wrap: true, errorMessage: message }),
      );
      const all = Array.from(
        container.querySelectorAll("[data-pk-status-slot] > span"),
      );
      const hidden = all
        .filter((node) => node.getAttribute("aria-hidden") === "true")
        .map((node) => `${node.className}|${node.textContent}`);
      const classes = all.map((node) => node.className);
      unmount();
      return { hidden, classes };
    };
    const idle = cells("idle");
    for (const name of idle.classes) {
      expect(name).toContain("whitespace-normal");
      expect(name).not.toContain("whitespace-nowrap");
    }
    expect(cells("error").hidden).toEqual(idle.hidden);
    expect(idle.hidden.join("")).toContain(message);
  });

  it("speaks Arabic and lays out with logical properties under RTL", () => {
    const { container } = render(slot("saving", "ar"));
    expect(screen.getByRole("status")).toHaveTextContent(
      ar.prepkit.ui.status.saving,
    );
    const root = container.querySelector("[data-pk-status-slot]");
    expect(root?.className).toContain("text-start");
    expect(root?.innerHTML).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
  });
});
