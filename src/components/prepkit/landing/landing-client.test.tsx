import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  social: vi.fn(),
  member: false,
}));
// Prompt 70 P1-2: the landing reads the viewer from the session after
// hydration; these tests set it directly.
vi.mock("../detail/use-member", () => ({
  useMemberMode: () => (mocks.member ? "member" : "guest"),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { signIn: { social: mocks.social } },
}));
vi.mock("../account/sign-in-form", () => ({
  SignInForm: ({ next, source }: { next: string | null; source?: string }) => (
    <form aria-label="sign-in" data-source={source}>
      {next ?? "none"}
    </form>
  ),
}));

import {
  clearAnonymousState,
  readAnonymousHandoff,
  readAnonymousState,
} from "@/lib/prepkit/anonymous-state";

import { SocialSignInSection } from "../account/social-sign-in-buttons";
import { CommandPalette } from "../shell/command-palette";
import { DirectoryMenu } from "../shell/directory-menu";
import { FaqAccordion } from "./faq-accordion";
import { MobileCtaBar } from "./mobile-cta-bar";
import { PolicyChecker } from "./policy-checker";
import { StepObserver } from "./step-observer";
import { LandingTabs } from "./tabs";
import { TryQuestion } from "./try-question";
import { HERO_CTA_ID } from "./use-hero-cta";

const copy = {
  title: "Sign in to save",
  body: "It is free",
  close: "Close",
  fullPage: "Full page",
};

type ObserverCallback = (entries: { isIntersecting: boolean }[]) => void;
let observers: { callback: ObserverCallback; target: Element | null }[] = [];

beforeEach(() => {
  mocks.member = false;
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  observers = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      callback: ObserverCallback;
      constructor(callback: ObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        observers.push({ callback: this.callback, target });
      }
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("landing tabs", () => {
  it("keeps every panel in the HTML and moves with arrow, Home and End keys", () => {
    render(
      <LandingTabs
        label="Modes"
        tabs={[
          { id: "a", label: "Alpha" },
          { id: "b", label: "Beta" },
          { id: "c", label: "Gamma" },
        ]}
        panels={[<p key="a">One</p>, <p key="b">Two</p>, <p key="c">Three</p>]}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(screen.getByText("Two")).not.toBeVisible();
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowRight" });
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    expect(screen.getByText("Two")).toBeVisible();
    fireEvent.keyDown(tabs[1] as HTMLElement, { key: "End" });
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tabs[2] as HTMLElement, { key: "ArrowRight" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowLeft" });
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tabs[2] as HTMLElement, { key: "Home" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: "a" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.click(tabs[1] as HTMLElement);
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
  });
});

describe("FAQ accordion", () => {
  // Prompt 64 P0-2: native disclosure, answers in the server HTML.
  it("renders every answer in a native details element, closed by default", () => {
    const { container } = render(
      <FaqAccordion
        items={[
          { id: "one", question: "Question one?", answer: "Answer one." },
          { id: "two", question: "Question two?", answer: "Answer two." },
        ]}
      />,
    );
    const details = container.querySelectorAll("details");
    expect(details).toHaveLength(2);
    for (const item of details) expect(item).not.toHaveAttribute("open");
    // Questions are headings inside the summary; answers are in the DOM.
    expect(
      screen
        .getByRole("heading", { level: 3, name: "Question one?" })
        .closest("summary"),
    ).not.toBeNull();
    expect(container.textContent).toContain("Answer two.");
    // No script-driven hidden regions remain.
    expect(container.querySelector("[hidden]")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });
});

describe("mobile sticky call to action", () => {
  function renderBar() {
    return render(
      <>
        <div id={HERO_CTA_ID} />
        <div id="pk-landing-final" />
        <input aria-label="field" />
        <MobileCtaBar
          href="/en/sign-in"
          label="Start free"
          regionLabel="Get started"
          dismissLabel="Dismiss"
        />
      </>,
    );
  }

  it("appears after the hero CTA leaves, steps aside for typing and the final band, and dismisses", () => {
    renderBar();
    const region = screen.getByRole("region", { hidden: true });
    expect(region).not.toBeVisible();
    const hero = observers.find(
      (item) => item.target?.id === HERO_CTA_ID,
    ) as (typeof observers)[number];
    const final = observers.find(
      (item) => item.target?.id === "pk-landing-final",
    ) as (typeof observers)[number];
    act(() => hero.callback([{ isIntersecting: false }]));
    expect(region).toBeVisible();
    fireEvent.focusIn(screen.getByLabelText("field"));
    expect(region).not.toBeVisible();
    fireEvent.focusOut(screen.getByLabelText("field"));
    expect(region).toBeVisible();
    act(() => final.callback([{ isIntersecting: true }]));
    expect(region).not.toBeVisible();
    act(() => final.callback([{ isIntersecting: false }]));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(region).not.toBeVisible();
    expect(
      window.sessionStorage.getItem("prepkit.landing.mobileCta.dismissed"),
    ).toBe("1");
  });

  it("does not come back under a press that moves focus out of a field", () => {
    vi.useFakeTimers();
    try {
      render(
        <>
          <div id={HERO_CTA_ID} />
          <div id="pk-landing-final" />
          <input aria-label="field" />
          <button type="button">Continue anyway</button>
          <MobileCtaBar
            href="/en/sign-in"
            label="Start free"
            regionLabel="Get started"
            dismissLabel="Dismiss"
          />
        </>,
      );
      const region = screen.getByRole("region", { hidden: true });
      const hero = observers.find((item) => item.target?.id === HERO_CTA_ID);
      act(() => hero?.callback([{ isIntersecting: false }]));
      const field = screen.getByLabelText("field");
      const button = screen.getByRole("button", { name: "Continue anyway" });
      fireEvent.focusIn(field);
      expect(region).not.toBeVisible();
      // Pressing a button below the field blurs the field before the press
      // ends. Showing the bar then would put it under the finger, and the
      // release would land on the bar instead of the button (prompt 62 V.1).
      fireEvent.pointerDown(button);
      fireEvent.focusOut(field);
      fireEvent.focusIn(button);
      expect(region).not.toBeVisible();
      fireEvent.pointerUp(button);
      fireEvent.click(button);
      expect(region).not.toBeVisible();
      act(() => {
        vi.runAllTimers();
      });
      expect(region).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays dismissed for the tab", () => {
    window.sessionStorage.setItem("prepkit.landing.mobileCta.dismissed", "1");
    renderBar();
    const hero = observers.find((item) => item.target?.id === HERO_CTA_ID);
    act(() => hero?.callback([{ isIntersecting: false }]));
    expect(screen.getByRole("region", { hidden: true })).not.toBeVisible();
  });
});

describe("FAQ accordion default state", () => {
  it("opens only the requested answer", () => {
    const { container } = render(
      <FaqAccordion
        defaultOpen="two"
        items={[
          { id: "one", question: "Question one?", answer: "Answer one." },
          { id: "two", question: "Question two?", answer: "Answer two." },
        ]}
      />,
    );
    const [one, two] = container.querySelectorAll("details");
    expect(one).not.toHaveAttribute("open");
    expect(two).toHaveAttribute("open");
  });
});

describe("company AI-rule checker", () => {
  const labels = {
    input: "Company",
    placeholder: "Try Acme",
    none: "Not tracked",
    source: "Source",
    status: {
      yes: "Allowed",
      some_rounds: "Some rounds",
      no: "Not allowed",
      unknown: "Unknown",
    },
  };
  const rows = [
    {
      name: "Acme",
      status: "no" as const,
      sourceHref: "https://example.invalid/a",
      sourceDated: "Source dated Apr 22, 2026",
      lastChecked: "Last checked Sep 29, 2026",
    },
    {
      name: "Globex Labs",
      status: "unknown" as const,
      sourceHref: null,
      sourceDated: null,
      lastChecked: null,
    },
  ];

  it("marks a policy past its review window as possibly out of date (prompt 70 P3-10)", () => {
    const { rerender } = render(
      <PolicyChecker
        rows={[{ ...(rows[0] as (typeof rows)[number]), stale: true }]}
        labels={{ ...labels, stale: "May be out of date" }}
      />,
    );
    expect(screen.getByText("May be out of date")).toBeVisible();
    rerender(
      <PolicyChecker
        rows={[{ ...(rows[0] as (typeof rows)[number]), stale: false }]}
        labels={{ ...labels, stale: "May be out of date" }}
      />,
    );
    expect(screen.queryByText("May be out of date")).toBeNull();
  });

  it("shows the first company first, then matches by prefix or substring", () => {
    render(<PolicyChecker rows={rows} labels={labels} />);
    expect(screen.getByText("Not allowed")).toBeVisible();
    expect(screen.getByRole("link", { name: "Source" })).toHaveAttribute(
      "href",
      "https://example.invalid/a",
    );
    // P1-31: both dates are shown, each with its own label.
    expect(
      screen.getByText("Source dated Apr 22, 2026 · Last checked Sep 29, 2026"),
    ).toBeVisible();
    const box = screen.getByRole("combobox", { name: "Company" });
    fireEvent.change(box, { target: { value: "labs" } });
    expect(screen.getByText("Unknown")).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
    expect(document.querySelector("[data-policy-dates]")).toBeNull();
    fireEvent.change(box, { target: { value: "initech" } });
    expect(screen.getByText("Not tracked")).toBeVisible();
  });

  it("says nothing is tracked when there are no rows", () => {
    render(<PolicyChecker rows={[]} labels={labels} />);
    expect(screen.getByText("Not tracked")).toBeVisible();
  });
});

describe("how-it-works step observer", () => {
  it("starts on step one above the fold and follows the step in view", () => {
    const { container } = render(
      <StepObserver steps={3}>
        <div data-how-step="1" />
        <div data-how-step="2" />
        <div data-how-step="3" />
      </StepObserver>,
    );
    const root = container.firstElementChild as HTMLElement;
    // jsdom reports top 0, so the section counts as reached: stays finished.
    expect(root.dataset.step).toBe("3");
    const second = observers.find(
      (item) => (item.target as HTMLElement)?.dataset.howStep === "2",
    ) as (typeof observers)[number];
    act(() =>
      second.callback([
        { isIntersecting: false, target: second.target } as never,
        { isIntersecting: true, target: second.target } as never,
      ]),
    );
    expect(root.dataset.step).toBe("2");
  });

  it("starts from the first step while the section is still below", () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ top: 500 } as DOMRect);
    const { container } = render(
      <StepObserver steps={3}>
        <div data-how-step="1" />
      </StepObserver>,
    );
    expect((container.firstElementChild as HTMLElement).dataset.step).toBe("1");
    rect.mockRestore();
  });
});

describe("command palette", () => {
  it("opens from its button and from Ctrl+K or slash, but not while typing", () => {
    render(
      <>
        <input aria-label="elsewhere" />
        <CommandPalette
          label="Search"
          title="Search the directory"
          searchHref="/en/search"
        >
          <form role="search">
            <input name="q" aria-label="query" defaultValue="graphs" />
          </form>
        </CommandPalette>
      </>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByRole("search")).toBeInTheDocument();
    // The current query is focused and selected for refining.
    const query = screen.getByLabelText("query") as HTMLInputElement;
    expect(query).toHaveFocus();
    expect([query.selectionStart, query.selectionEnd]).toEqual([0, 6]);
    // "/" types into the palette field; the combo still closes it.
    fireEvent.keyDown(query, { key: "/" });
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.keyDown(query, { key: "k", metaKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    // Prompt 61 P4.4: never intercepted while editing text elsewhere.
    const elsewhere = screen.getByLabelText("elsewhere");
    fireEvent.keyDown(elsewhere, { key: "/" });
    fireEvent.keyDown(elsewhere, { key: "k", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "/" });
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.keyDown(window, { key: "x" });
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("returns focus to where the visitor was and only one palette answers", async () => {
    // jsdom has no layout; treat connected elements as shown.
    const rects = vi
      .spyOn(HTMLElement.prototype, "getClientRects")
      .mockReturnValue([{}] as unknown as DOMRectList);
    render(
      <>
        <button type="button">before</button>
        <CommandPalette label="First" title="First" searchHref="/en/search">
          <form role="search" aria-label="first" />
        </CommandPalette>
        <CommandPalette label="Second" title="Second" searchHref="/en/search">
          <form role="search" aria-label="second" />
        </CommandPalette>
      </>,
    );
    const before = screen.getByRole("button", { name: "before" });
    before.focus();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("search", { name: "second" })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(before).toHaveFocus());
    // The touch trigger is a labeled button and opens the same dialog.
    fireEvent.click(screen.getByRole("button", { name: /First/ }));
    expect(screen.getByRole("search", { name: "first" })).toBeInTheDocument();
    rects.mockRestore();
  });

  it("is a link to the server search page before hydration", () => {
    const html = renderToStaticMarkup(
      <CommandPalette
        label="Search"
        title="Search"
        searchHref="/ar/search?q=graph"
      >
        <form role="search" />
      </CommandPalette>,
    );
    expect(html).toContain('href="/ar/search?q=graph"');
    expect(html).not.toContain("<button");
  });
});

describe("directory mega-menu", () => {
  it("lists every category with a link", async () => {
    render(
      <DirectoryMenu
        label="Directory"
        items={[
          { id: "all", label: "All resources", href: "/en/search" },
          {
            id: "algorithms",
            label: "Algorithms",
            href: "/en/search?category=algorithms",
          },
          { id: "other", label: "Other", href: "/en/search?category=other" },
        ]}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Directory" });
    fireEvent.pointerDown(trigger, {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(
      await screen.findByRole("menuitem", { name: "Algorithms" }),
    ).toHaveAttribute("href", "/en/search?category=algorithms");
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
  });
});

describe("try a question before sign-in", () => {
  const labels = {
    label: "Your answer",
    placeholder: "Type",
    submit: "Continue to practice",
    required: "Write an answer first.",
    saveFailed: "Could not keep it.",
    secret: "Remove the key.",
    continue: "Continue anyway",
    note: "Stays here.",
  };

  function renderTry(signedIn: boolean) {
    mocks.member = signedIn;
    return render(
      <TryQuestion
        locale="en"
        mode="behavioral"
        question="Tell me about a disagreement."
        labels={labels}
        signedIn={signedIn}
        practicePath="/en/member/interviews?mode=behavioral&draft=1"
        signInHref="/en/sign-in"
        dialog={copy}
      />,
    );
  }

  it("keeps a key-free draft in this browser and opens the gate", async () => {
    renderTry(false);
    fireEvent.change(screen.getByLabelText("Your answer"), {
      target: { value: "  We used data to decide.  " },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to practice" }),
    );
    const expected = {
      mode: "behavioral",
      questionId: "landing:behavioral",
      question: "Tell me about a disagreement.",
      answer: "We used data to decide.",
    };
    expect(readAnonymousState("interviewDraft")).toEqual(expected);
    // Same-tab mirror for a sign-in that stays in this tab.
    expect(
      JSON.parse(
        window.sessionStorage.getItem("prepkit.anon.v1.interviewDraft") ??
          "null",
      )?.value,
    ).toEqual(expected);
    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("refuses a provider-key-shaped answer instead of storing it", () => {
    renderTry(false);
    fireEvent.change(screen.getByLabelText("Your answer"), {
      target: { value: "my key is sk-abcdefghijklmnopqrstuvwxyz" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to practice" }),
    );
    expect(screen.getByLabelText("Your answer")).toHaveAccessibleDescription(
      /Remove the key\./,
    );
    expect(readAnonymousState("interviewDraft")).toBeNull();
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Continue anyway" }),
    ).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.change(screen.getByLabelText("Your answer"), {
      target: { value: "fixed" },
    });
    expect(
      screen.getByLabelText("Your answer"),
    ).not.toHaveAccessibleDescription(/Remove the key/);
  });

  it("still offers sign-in in this tab when storage is blocked, keeping the text", async () => {
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    try {
      renderTry(false);
      fireEvent.change(screen.getByLabelText("Your answer"), {
        target: { value: "Kept only in memory." },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Continue to practice" }),
      );
      expect(screen.getByLabelText("Your answer")).toHaveAccessibleDescription(
        /Could not keep it\./,
      );
      expect(screen.getByLabelText("Your answer")).toHaveValue(
        "Kept only in memory.",
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Continue anyway" }));
      expect(await screen.findByRole("dialog")).toBeVisible();
      // The same-tab memory copy still carries the answer to practice.
      expect(readAnonymousHandoff("interviewDraft")).toMatchObject({
        answer: "Kept only in memory.",
      });
    } finally {
      setItem.mockRestore();
      clearAnonymousState("interviewDraft");
    }
  });

  it("lets a signed-in member continue to practice when storage is blocked", () => {
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    try {
      renderTry(true);
      fireEvent.change(screen.getByLabelText("Your answer"), {
        target: { value: "Answer" },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Continue to practice" }),
      );
      expect(mocks.push).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Continue anyway" }));
      expect(mocks.push).toHaveBeenCalledWith(
        "/en/member/interviews?mode=behavioral&draft=1",
      );
    } finally {
      setItem.mockRestore();
      clearAnonymousState("interviewDraft");
    }
  });

  it("asks for an answer before saving anything", () => {
    renderTry(false);
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to practice" }),
    );
    expect(screen.getByLabelText("Your answer")).toHaveAccessibleDescription(
      /Write an answer first\./,
    );
    expect(screen.getByLabelText("Your answer")).toHaveFocus();
    expect(readAnonymousHandoff("interviewDraft")).toBeNull();
  });

  it("reserves the error line so the actions never move (P1-4)", () => {
    renderTry(false);
    const field = screen.getByLabelText("Your answer");
    const form = field.closest("form") as HTMLFormElement;
    const button = screen.getByRole("button", { name: "Continue to practice" });
    const layout = () =>
      Array.from(form.children).indexOf(button.parentElement as Element);
    const before = { children: form.children.length, index: layout() };
    const line = field.nextElementSibling as HTMLElement;
    expect(line).toHaveClass("min-h-5");
    expect(line).toBeEmptyDOMElement();
    fireEvent.click(button);
    expect(line).toHaveTextContent("Write an answer first.");
    expect(form.children.length).toBe(before.children);
    expect(layout()).toBe(before.index);
    expect(field).toHaveAttribute("aria-invalid", "true");
  });

  it("drops the visitor note for a signed-in member (P1-3)", () => {
    mocks.member = true;
    render(
      <TryQuestion
        locale="en"
        mode="behavioral"
        question="Tell me about a disagreement."
        labels={{ ...labels, submit: "Continue practicing", note: null }}
        signedIn
        practicePath="/en/member/interviews?mode=behavioral&draft=1"
        signInHref="/en/sign-in"
        dialog={copy}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Continue practicing" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Stays here.")).toBeNull();
    expect(screen.getByLabelText("Your answer")).not.toHaveAttribute(
      "aria-describedby",
    );
  });

  it("opens and closes the fictional sample report", () => {
    render(
      <TryQuestion
        locale="en"
        mode="system_design"
        question="Design a feed."
        labels={labels}
        signedIn={false}
        practicePath="/en/member/interviews?mode=system_design&draft=1"
        signInHref="/en/sign-in"
        dialog={copy}
        sample={{
          open: "See a sample report",
          tag: "Sample",
          report: <p>Fictional sample body</p>,
        }}
      />,
    );
    const open = screen.getByRole("button", { name: /See a sample report/ });
    fireEvent.click(open);
    expect(open).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Fictional sample body")).toBeVisible();
    fireEvent.click(open);
    expect(open).toHaveAttribute("aria-expanded", "false");
  });

  describe("instant quick check", () => {
    const check = {
      title: "What your answer covers",
      tag: "Quick check",
      caption: "Runs in your browser.",
      summary: [
        "Found: 0 of 4",
        "Found: 1 of 4",
        "Found: 2 of 4",
        "Found: 3 of 4",
        "Found: 4 of 4",
      ],
      found: "Found",
      missing: "Not found",
      notChecked: "Not checked",
      submit: "Check my answer",
      again: "Check again",
      next: "Continue to practice for a score.",
      signal: {
        context: { label: "Situation", tip: "Set the scene." },
        ownAction: { label: "Your part", tip: "Say what you did." },
        result: { label: "Result", tip: "Close with a number." },
        reflection: { label: "What you learned", tip: "Add a lesson." },
      },
    };

    function renderCheck() {
      return render(
        <TryQuestion
          locale="en"
          mode="behavioral"
          question="Tell me about a disagreement."
          labels={labels}
          signedIn={false}
          practicePath="/en/member/interviews?mode=behavioral&draft=1"
          signInHref="/en/sign-in"
          dialog={copy}
          check={check}
        />,
      );
    }

    it("quotes the visitor's own sentence without saving or sending anything", async () => {
      renderCheck();
      fireEvent.change(screen.getByLabelText("Your answer"), {
        target: {
          value: "Our team disagreed before launch. I wrote down both options.",
        },
      });
      fireEvent.click(screen.getByRole("button", { name: "Check my answer" }));
      const heading = await screen.findByRole("heading", {
        name: "What your answer covers",
      });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(screen.getByText("Found: 2 of 4")).toBeVisible();
      expect(
        screen.getByText("I wrote down both options."),
      ).toBeInTheDocument();
      expect(screen.getByText("Close with a number.")).toBeVisible();
      // Checking keeps nothing and opens no gate.
      expect(readAnonymousHandoff("interviewDraft")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Check again" }),
      ).toBeInTheDocument();
    });

    it("retires the result on edit and still continues to practice", async () => {
      renderCheck();
      const field = screen.getByLabelText("Your answer");
      fireEvent.change(field, { target: { value: "I shipped it." } });
      fireEvent.click(screen.getByRole("button", { name: "Check my answer" }));
      await screen.findByRole("heading", { name: "What your answer covers" });
      fireEvent.change(field, {
        target: { value: "I shipped it in 2 weeks." },
      });
      expect(
        screen.queryByRole("heading", { name: "What your answer covers" }),
      ).toBeNull();
      fireEvent.click(
        screen.getByRole("button", { name: "Continue to practice" }),
      );
      expect(readAnonymousHandoff("interviewDraft")).toMatchObject({
        answer: "I shipped it in 2 weeks.",
      });
      expect(await screen.findByRole("dialog")).toBeVisible();
      clearAnonymousState("interviewDraft");
    });

    it("refuses to check a key-shaped answer", () => {
      renderCheck();
      fireEvent.change(screen.getByLabelText("Your answer"), {
        target: { value: "sk-or-v1-abcdefghijklmnopqrstuvwxyz0123" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Check my answer" }));
      expect(screen.getByLabelText("Your answer")).toHaveAccessibleDescription(
        /Remove the key\./,
      );
    });
  });

  it("sends a signed-in member straight to practice", () => {
    renderTry(true);
    fireEvent.change(screen.getByLabelText("Your answer"), {
      target: { value: "Answer" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Continue to practice" }),
    );
    expect(mocks.push).toHaveBeenCalledWith(
      "/en/member/interviews?mode=behavioral&draft=1",
    );
  });
});

describe("social sign-in buttons", () => {
  const config = {
    providers: ["github", "google"] as ("github" | "google")[],
    labels: {
      github: "Continue with GitHub",
      google: "Continue with Google",
      failed: "Could not start",
      orEmail: "or email",
    },
  };

  it("starts the provider flow with the validated return path", async () => {
    mocks.social.mockResolvedValue({ error: null });
    render(
      <SocialSignInSection
        locale="en"
        config={config}
        next="/en/member/saved"
      />,
    );
    expect(screen.getByText("or email")).toBeVisible();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Continue with GitHub" }),
      );
    });
    const call = mocks.social.mock.calls[0]?.[0] as {
      provider: string;
      callbackURL: string;
    };
    expect(call.provider).toBe("github");
    expect(call.callbackURL).toMatch(/^\/en\/sign-in\/complete\?r=/);
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toBeDisabled();
  });

  it.each([
    [
      "an error result",
      () => mocks.social.mockResolvedValue({ error: { status: 400 } }),
    ],
    [
      "a thrown request",
      () => mocks.social.mockRejectedValue(new Error("offline")),
    ],
  ])("reports %s and re-enables the buttons", async (_label, arrange) => {
    arrange();
    render(
      <SocialSignInSection
        locale="en"
        config={config}
        next={null}
        divider={false}
      />,
    );
    expect(screen.queryByText("or email")).toBeNull();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Google" }),
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not start");
    expect(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    ).toBeEnabled();
  });
});
