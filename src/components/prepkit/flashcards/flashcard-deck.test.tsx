import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Prompt 68: the flashcard deck client leaf. Session, tRPC and translations
 * are stubbed; ordering, persistence, shortcuts and announcements are the
 * shipped code. The guest store is the real one on jsdom's localStorage.
 */
const mocks = vi.hoisted(() => ({
  mode: "guest" as "guest" | "member" | "loading",
  progressData: undefined as unknown,
  progressPending: false,
  mutate: vi.fn(),
  mergeMutate: vi.fn(),
  refetch: vi.fn(),
  setData: vi.fn(),
  invalidate: vi.fn(async () => undefined),
}));

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace: string) => (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${Object.values(values).join(" ")}` : ""}`,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/en/questions/practice/flashcards",
}));
vi.mock("@/components/prepkit/detail/use-member", () => ({
  useMemberMode: () => mocks.mode,
  useSignInHref: () => "/en/sign-in",
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    useUtils: () => ({
      flashcards: {
        progress: {
          cancel: async () => undefined,
          setData: mocks.setData,
          invalidate: mocks.invalidate,
        },
      },
    }),
    flashcards: {
      progress: {
        useQuery: () => ({
          data: mocks.progressData,
          isPending: mocks.progressPending,
          refetch: mocks.refetch,
        }),
      },
      mark: { useMutation: () => ({ mutate: mocks.mutate, isPending: false }) },
      mergeGuest: {
        useMutation: () => ({ mutate: mocks.mergeMutate, isPending: false }),
      },
    },
  },
}));

import { FLASHCARD_GUEST_KEY } from "@/lib/prepkit/flashcard-guest";

import { type DeckCard, FlashcardDeck } from "./flashcard-deck";

const card = (slug: string, snippet = false): DeckCard => ({
  slug,
  href: `/en/questions/practice/${slug}`,
  title: `Title ${slug}`,
  prompt: `Prompt ${slug}`,
  hints: [`Hint ${slug}`],
  outline: [`Outline ${slug}`],
  pitfalls: [`Pitfall ${slug}`],
  snippet: snippet
    ? { language: "python", label: "Code (Python)", code: "print('x')" }
    : null,
  difficulty: "PrepKit's estimate: Medium",
  topic: "Concurrency",
});
const cards = [card("q-one", true), card("q-two"), card("q-three")];

function deck(props: Partial<Parameters<typeof FlashcardDeck>[0]> = {}) {
  return (
    <FlashcardDeck
      locale="en"
      cards={cards}
      label={<p data-original-question-label>PrepKit-written</p>}
      nextHref="/en/questions/practice/flashcards?page=2"
      againHref="/en/questions/practice/flashcards"
      {...props}
    />
  );
}
const current = () =>
  document.querySelector("[data-flashcard]")?.getAttribute("data-flashcard");
const announcer = () =>
  document.querySelector("[data-flashcard-announcer]")?.textContent;
const stored = () =>
  JSON.parse(window.localStorage.getItem(FLASHCARD_GUEST_KEY) ?? "null");

beforeEach(() => {
  window.localStorage.clear();
  mocks.mode = "guest";
  mocks.progressData = undefined;
  mocks.progressPending = false;
  for (const fn of [
    mocks.mutate,
    mocks.mergeMutate,
    mocks.refetch,
    mocks.setData,
  ])
    fn.mockReset();
});

describe("prompt 68 flashcard deck", () => {
  it("server-renders the first card's front with the label and an LTR snippet", () => {
    const markup = renderToString(deck());
    expect(markup).toContain('data-flashcard="q-one"');
    expect(markup).toContain("Title q-one");
    expect(markup).toContain("Prompt q-one");
    expect(markup).toContain("data-original-question-label");
    expect(markup).toMatch(/<pre[^>]*dir="ltr"[^>]*translate="no"/);
    expect(markup).toContain("PrepKit&#x27;s estimate: Medium");
    expect(markup).toContain("prepkit.flashcards.position 1 3");
  });

  it("flips to reveal the outline and pitfalls, with hints as a disclosure", () => {
    render(deck());
    const back = document.querySelector("[data-flashcard-back]") as HTMLElement;
    expect(back.hidden).toBe(true);
    expect(document.querySelector("[data-flashcard-mark]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /showAnswer/ }));
    expect(back.hidden).toBe(false);
    expect(back.textContent).toContain("Outline q-one");
    expect(back.textContent).toContain("Pitfall q-one");
    expect(back.querySelector("details summary")?.textContent).toBe(
      "prepkit.flashcards.hints",
    );
    expect(
      screen
        .getByRole("button", { name: /hideAnswer/ })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("marks Got it and Review again, announces, and stores guest marks", () => {
    render(deck());
    fireEvent.click(screen.getByRole("button", { name: /showAnswer/ }));
    fireEvent.click(screen.getByRole("button", { name: /gotIt/ }));
    expect(current()).toBe("q-two");
    expect(announcer()).toBe(
      "prepkit.flashcards.announceKnown prepkit.flashcards.announceCard 2 3 Title q-two",
    );
    fireEvent.click(screen.getByRole("button", { name: /showAnswer/ }));
    fireEvent.click(screen.getByRole("button", { name: /reviewAgain/ }));
    expect(current()).toBe("q-three");
    expect(stored().entries).toEqual([
      expect.objectContaining({
        slug: "q-one",
        status: "known",
        reviewCount: 1,
      }),
      expect.objectContaining({
        slug: "q-two",
        status: "review",
        reviewCount: 1,
      }),
    ]);
    // The store never holds question text.
    expect(window.localStorage.getItem(FLASHCARD_GUEST_KEY)).not.toContain(
      "Prompt",
    );
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("supports Space/Enter to flip and 1/2 to mark, never inside a form field", () => {
    const { container } = render(
      <>
        <input aria-label="search" />
        {deck()}
      </>,
    );
    const field = container.querySelector("input") as HTMLInputElement;
    fireEvent.keyDown(field, { key: " " });
    fireEvent.keyDown(field, { key: "1" });
    expect(
      (document.querySelector("[data-flashcard-back]") as HTMLElement).hidden,
    ).toBe(true);
    expect(current()).toBe("q-one");
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(
      (document.querySelector("[data-flashcard-back]") as HTMLElement).hidden,
    ).toBe(false);
    fireEvent.keyDown(document.body, { key: "2" });
    expect(current()).toBe("q-two");
    // 1 does nothing until the answer is shown.
    fireEvent.keyDown(document.body, { key: "1" });
    expect(current()).toBe("q-two");
    fireEvent.keyDown(document.body, { key: " " });
    fireEvent.keyDown(document.body, { key: "1" });
    expect(current()).toBe("q-three");
    expect(
      document.querySelector("[data-flashcard-shortcuts]")?.textContent,
    ).toBe("prepkit.flashcards.shortcuts");
  });

  it("orders review cards first, then unseen, then known, from stored marks", () => {
    window.localStorage.setItem(
      FLASHCARD_GUEST_KEY,
      JSON.stringify({
        version: 1,
        entries: [
          {
            slug: "q-one",
            status: "known",
            reviewCount: 1,
            updatedAt: "2026-12-13T10:00:00.000Z",
          },
          {
            slug: "q-three",
            status: "review",
            reviewCount: 2,
            updatedAt: "2026-12-13T10:05:00.000Z",
          },
        ],
      }),
    );
    render(deck());
    expect(current()).toBe("q-three");
    expect(document.querySelector("[data-flashcard-stored]")?.textContent).toBe(
      "prepkit.flashcards.lastReview",
    );
  });

  it("keeps guest progress across a reload", () => {
    const first = render(deck());
    fireEvent.click(screen.getByRole("button", { name: /showAnswer/ }));
    fireEvent.click(screen.getByRole("button", { name: /reviewAgain/ }));
    first.unmount();
    render(deck());
    // q-one was marked Review again, so it leads the reloaded deck.
    expect(current()).toBe("q-one");
  });

  it("saves a member mark with the stored version and finishes with a summary", () => {
    mocks.mode = "member";
    mocks.progressData = [
      {
        slug: "q-two",
        status: "known",
        reviewCount: 1,
        version: 4,
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    ];
    mocks.mutate.mockImplementation((input, handlers) =>
      handlers.onSuccess({
        slug: input.slug,
        status: input.status,
        reviewCount: 1,
        version: input.expectedVersion + 1,
        updatedAt: "2026-12-13T11:00:00.000Z",
      }),
    );
    render(deck());
    // Unseen q-one and q-three first, then the known q-two.
    expect(current()).toBe("q-one");
    for (const mark of ["gotIt", "reviewAgain", "gotIt"]) {
      fireEvent.click(screen.getByRole("button", { name: /showAnswer/ }));
      fireEvent.click(screen.getByRole("button", { name: new RegExp(mark) }));
    }
    expect(mocks.mutate.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({
        slug: "q-one",
        status: "known",
        expectedVersion: 0,
      }),
      expect.objectContaining({
        slug: "q-three",
        status: "review",
        expectedVersion: 0,
      }),
      expect.objectContaining({
        slug: "q-two",
        status: "known",
        expectedVersion: 4,
      }),
    ]);
    expect(window.localStorage.getItem(FLASHCARD_GUEST_KEY)).toBeNull();
    expect(
      document.querySelector("[data-flashcard-summary-counts]")?.textContent,
    ).toBe("prepkit.flashcards.summaryBody 2 1");
    expect(announcer()).toBe(
      "prepkit.flashcards.announceKnown prepkit.flashcards.announceFinished",
    );
    expect(
      screen.getByRole("link", { name: "prepkit.flashcards.next" }),
    ).toBeTruthy();
    expect(
      document
        .querySelector("[data-flashcard-storage]")
        ?.getAttribute("data-flashcard-storage"),
    ).toBe("member");
  });

  it("keeps the mark on the page after a failed save and retries it", () => {
    mocks.mode = "member";
    mocks.progressData = [];
    let attempt = 0;
    mocks.mutate.mockImplementation((input, handlers) => {
      attempt += 1;
      if (attempt === 1)
        handlers.onError({ data: { code: "INTERNAL_SERVER_ERROR" } });
      else
        handlers.onSuccess({
          slug: input.slug,
          status: input.status,
          reviewCount: 1,
          version: 1,
          updatedAt: "2026-12-13T11:00:00.000Z",
        });
    });
    render(deck({ cards: [card("q-one"), card("q-two")] }));
    fireEvent.click(screen.getByRole("button", { name: /showAnswer/ }));
    fireEvent.click(screen.getByRole("button", { name: /reviewAgain/ }));
    expect(
      document
        .querySelector("[data-flashcard-save]")
        ?.getAttribute("data-flashcard-save"),
    ).toBe("failed");
    expect(screen.getByRole("alert").textContent).toContain(
      "prepkit.flashcards.saveFailed",
    );
    // The deck moved on; the mark is still counted for the session.
    expect(current()).toBe("q-two");
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /retry/ }));
    });
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
    expect(mocks.mutate.mock.calls[1]?.[0]).toMatchObject({
      slug: "q-one",
      status: "review",
    });
    expect(
      document
        .querySelector("[data-flashcard-save]")
        ?.getAttribute("data-flashcard-save"),
    ).toBe("saved");
  });

  it("offers to merge guest marks after sign-in and clears them only on success", () => {
    mocks.mode = "member";
    mocks.progressData = [];
    const entries = [
      {
        slug: "q-one",
        status: "review",
        reviewCount: 1,
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    ];
    window.localStorage.setItem(
      FLASHCARD_GUEST_KEY,
      JSON.stringify({ version: 1, entries }),
    );
    mocks.mergeMutate.mockImplementationOnce((_input, handlers) =>
      handlers.onError({}),
    );
    render(deck());
    fireEvent.click(
      screen.getByRole("button", { name: "prepkit.flashcards.sync.action" }),
    );
    expect(mocks.mergeMutate.mock.calls[0]?.[0]).toEqual({
      requestId: expect.stringMatching(/^flashcard-merge-/),
      entries,
    });
    expect(window.localStorage.getItem(FLASHCARD_GUEST_KEY)).not.toBeNull();
    mocks.mergeMutate.mockImplementationOnce((_input, handlers) =>
      handlers.onSuccess({ merged: 1, kept: 0, skipped: 0 }),
    );
    act(() => {
      fireEvent.click(
        screen.getByRole("button", { name: "prepkit.flashcards.sync.action" }),
      );
    });
    expect(window.localStorage.getItem(FLASHCARD_GUEST_KEY)).toBeNull();
    expect(
      document.querySelector('[data-flashcard-sync="done"]')?.textContent,
    ).toBe("prepkit.flashcards.sync.done 1");
  });

  it("renders in Arabic RTL with logical spacing and an LTR snippet", () => {
    const { container } = render(
      <div dir="rtl" lang="ar">
        {deck()}
      </div>,
    );
    const pre = container.querySelector("pre") as HTMLElement;
    expect(pre.getAttribute("dir")).toBe("ltr");
    expect(pre.closest("[dir='rtl']")).not.toBeNull();
    expect(container.innerHTML).not.toMatch(
      /\b(?:ml|mr|pl|pr)-\d|text-(?:left|right)\b/,
    );
  });
});
