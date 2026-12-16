import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useLayoutEffect } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import ar from "../../../messages/ar.json" with { type: "json" };
import en from "../../../messages/en.json" with { type: "json" };
import {
  type PkNotice,
  PkNoticeArea,
  type PkNoticeStorage,
  readDismissedNotices,
} from "./notice-area";

const catalogs = { en, ar } as const;

const NOTICES: PkNotice[] = [
  {
    id: "beta",
    tone: "info",
    title: "Practice is in beta",
    body: "Expect changes.",
  },
  { id: "policy", tone: "warning", title: "Policy update", dismissible: false },
  { id: "survey", title: "Quick survey", body: "Two questions." },
];

function area(
  props: {
    notices?: PkNotice[];
    storage?: PkNoticeStorage;
    visibleCount?: number;
    clientOnly?: boolean;
  } = {},
  locale: keyof typeof catalogs = "en",
) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={catalogs[locale] as unknown as Record<string, string>}
    >
      <div dir={locale === "ar" ? "rtl" : "ltr"}>
        <PkNoticeArea notices={props.notices ?? NOTICES} {...props} />
      </div>
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("PkNoticeArea (prompt 62 SF.12)", () => {
  it("merges stacked notices into one labelled region with a collapsed list", () => {
    render(area());
    const regions = screen.getAllByRole("region");
    expect(regions).toHaveLength(1);
    expect(regions[0]).toHaveAccessibleName(en.prepkit.ui.notices.label);
    expect(screen.getByText("Practice is in beta")).toBeVisible();
    expect(screen.getByText("Policy update")).not.toBeVisible();
    const toggle = screen.getByRole("button", { name: "Show 2 more notices" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const list = document.getElementById(
      toggle.getAttribute("aria-controls") ?? "",
    );
    expect(list).not.toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveTextContent(en.prepkit.ui.notices.showFewer);
    expect(list).toBeVisible();
    expect(list?.className).toContain("flex");
    expect(screen.getByText("Policy update")).toBeVisible();
  });

  it("server-renders every notice so nothing pops in after hydration", () => {
    window.localStorage.setItem("prepkit.notice.dismissed.beta", "1");
    const html = renderToString(area({ visibleCount: 3 }));
    for (const notice of NOTICES) expect(html).toContain(notice.title);
  });

  it("dismisses a notice, remembers only its id, and keeps focus in the region", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(area({ visibleCount: 3 }));
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss: Practice is in beta" }),
    );
    expect(screen.queryByText("Practice is in beta")).toBeNull();
    expect(setItem).toHaveBeenCalledWith("prepkit.notice.dismissed.beta", "1");
    expect(window.localStorage.length).toBe(1);
    expect(screen.getByRole("region")).toHaveFocus();
  });

  it("hides a remembered dismissal after mount and uses sessionStorage on request", () => {
    window.sessionStorage.setItem("prepkit.notice.dismissed.survey", "1");
    render(area({ storage: "session", visibleCount: 3 }));
    expect(screen.queryByText("Quick survey")).toBeNull();
    expect(screen.getByText("Practice is in beta")).toBeVisible();
  });

  it("never offers dismissal for a required notice", () => {
    render(area({ visibleCount: 3 }));
    expect(
      screen.queryByRole("button", { name: "Dismiss: Policy update" }),
    ).toBeNull();
  });

  it("renders nothing once every notice is dismissed", () => {
    const { container } = render(area({ notices: [NOTICES[0] as PkNotice] }));
    fireEvent.click(screen.getByRole("button", { name: /Dismiss/ }));
    expect(container.querySelector("[data-pk-notice-area]")).toBeNull();
  });

  it("still works when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readDismissedNotices(["beta"], "local").size).toBe(0);
    render(area({ visibleCount: 3 }));
    act(() => {
      fireEvent.click(
        screen.getByRole("button", { name: "Dismiss: Practice is in beta" }),
      );
    });
    expect(screen.queryByText("Practice is in beta")).toBeNull();
  });

  it("does not touch storage when persistence is off", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(area({ storage: "none", visibleCount: 3 }));
    fireEvent.click(screen.getByRole("button", { name: /Quick survey/ }));
    expect(setItem).not.toHaveBeenCalled();
  });

  it("localizes labels and keeps logical layout in Arabic", () => {
    const { container } = render(area({}, "ar"));
    expect(screen.getByRole("region")).toHaveAccessibleName(
      ar.prepkit.ui.notices.label,
    );
    expect(
      screen.getByRole("button", { name: `إخفاء: ${NOTICES[0]?.title}` }),
    ).toBeInTheDocument();
    const toggle = screen.getByRole("button", { expanded: false });
    // Arabic uses its dual form for two hidden notices.
    expect(toggle).toHaveTextContent("عرض إشعارين آخرين");
    expect(container.innerHTML).not.toMatch(
      /class="[^"]*\b(ml|mr|pl|pr|left|right|text-left|text-right)-/,
    );
  });
});

describe("client-only notice areas (prompt 62 P1-10)", () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("dir");
  });

  it.each(["en", "ar"] as const)(
    "never paints a remembered dismissal in a client-only tree (%s)",
    (locale) => {
      if (locale === "ar") document.documentElement.setAttribute("dir", "rtl");
      localStorage.setItem("prepkit.notice.dismissed.beta", "1");
      // A layout effect sees the first committed DOM, before any passive
      // effect could hide a remembered notice again.
      const firstPaint: string[] = [];
      function Probe() {
        useLayoutEffect(() => {
          firstPaint.push(document.body.textContent ?? "");
        }, []);
        return null;
      }
      render(
        <>
          {area({ clientOnly: true }, locale)}
          <Probe />
        </>,
      );
      expect(firstPaint[0]).toContain("Policy update");
      expect(firstPaint[0]).not.toContain("Practice is in beta");
      expect(screen.queryByText("Practice is in beta")).toBeNull();
      expect(screen.getByText("Policy update")).toBeVisible();
    },
  );
});
