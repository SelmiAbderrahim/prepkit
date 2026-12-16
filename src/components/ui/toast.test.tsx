import { ToastProvider, useToast } from "@/components/ui/toast";
import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ar from "../../../messages/ar.json" with { type: "json" };
import en from "../../../messages/en.json" with { type: "json" };

const catalogs = { en, ar } as const;

/** The provider reads `ui.notifications`, so it needs a real catalog. */
function renderIn(
  locale: keyof typeof catalogs,
  children: React.ReactNode,
  props: { durationMs?: number } = {},
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={catalogs[locale] as unknown as Record<string, string>}
    >
      <ToastProvider {...props}>{children}</ToastProvider>
    </NextIntlClientProvider>,
  );
}

function Trigger({ msg }: { msg: string }) {
  const { toast } = useToast();
  return (
    <button type="button" onClick={() => toast(msg)}>
      fire
    </button>
  );
}

describe("Toast", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders an aria-live region", () => {
    renderIn("en", <div />);
    expect(
      screen.getByRole("region", { name: en.ui.notifications }),
    ).toBeInTheDocument();
  });

  it("names the region from the catalog, not a hard-coded English string", () => {
    renderIn("ar", <div />);
    expect(
      screen.getByRole("region", { name: ar.ui.notifications }),
    ).toBeInTheDocument();
    // A screen reader in Arabic must not hear "Notifications".
    expect(ar.ui.notifications).not.toBe(en.ui.notifications);
  });

  it("shows a toast when triggered, then removes it after the duration", () => {
    renderIn("en", <Trigger msg="Saved" />, { durationMs: 1000 });
    act(() => {
      screen.getByText("fire").click();
    });
    expect(screen.getByText("Saved")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("uses the one global placement in LTR and RTL (prompt 62 SF.6)", () => {
    for (const locale of ["en", "ar"] as const) {
      const { unmount } = render(
        <div dir={locale === "ar" ? "rtl" : "ltr"}>
          <NextIntlClientProvider
            locale={locale}
            messages={catalogs[locale] as unknown as Record<string, string>}
          >
            <ToastProvider>
              <Trigger msg="Saved" />
            </ToastProvider>
          </NextIntlClientProvider>
        </div>,
      );
      const region = screen.getByRole("region", {
        name: catalogs[locale].ui.notifications,
      });
      // Placement lives in globals.css; no physical or centring utilities.
      expect(region.className).toBe("pk-toast-region");
      act(() => {
        screen.getByText("fire").click();
      });
      expect(region).toContainElement(screen.getByText("Saved"));
      unmount();
    }
  });

  it("throws if useToast is used outside the provider", () => {
    const orig = console.error;
    console.error = () => {};
    expect(() => render(<Trigger msg="x" />)).toThrow(
      /useToast must be used within/,
    );
    console.error = orig;
  });
});
