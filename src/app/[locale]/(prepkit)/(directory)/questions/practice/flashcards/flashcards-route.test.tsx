import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { NextIntlClientProvider, createTranslator } from "next-intl";
import type React from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "../../../../../../../../messages/ar.json";
import en from "../../../../../../../../messages/en.json";

/**
 * Prompt 68: `/[locale]/questions/practice/flashcards`, rendered with the
 * real catalogs and the real deck leaf (session still loading, as in the
 * server render). Readers are stubbed with rows of the real shape.
 */
const mocks = vi.hoisted(() => ({
  deck: vi.fn(),
  facets: vi.fn(),
}));
const catalogs = { en, ar } as const;

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getMessages: async ({ locale }: { locale: "en" | "ar" }) => catalogs[locale],
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: "en" | "ar";
    namespace: string;
  }) =>
    createTranslator({
      locale,
      messages: catalogs[locale],
      namespace: namespace as never,
    }),
}));
vi.mock("@/components/locale-messages", () => ({
  LocaleMessages: ({
    locale,
    messages,
    children,
  }: {
    locale: string;
    messages: never;
    children: React.ReactNode;
  }) => (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  ),
}));
vi.mock("@/components/query-providers", () => ({
  QueryProviders: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/en/questions/practice/flashcards",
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
vi.mock("@/components/prepkit/detail/use-member", () => ({
  useMemberMode: () => "loading",
  useSignInHref: () => "/en/sign-in",
}));
vi.mock("@/lib/trpc/client", () => ({
  trpc: {
    useUtils: () => ({}),
    flashcards: {
      progress: { useQuery: () => ({ data: undefined, isPending: true }) },
      mark: { useMutation: () => ({ mutate: vi.fn() }) },
      mergeGuest: { useMutation: () => ({ mutate: vi.fn() }) },
    },
  },
}));
vi.mock("@/server/prepkit/original-questions", () => ({
  readOriginalQuestionDeck: mocks.deck,
  readOriginalQuestionFacets: mocks.facets,
}));

import Page, { generateMetadata } from "./page";

const copy = (slug: string, locale: string) => ({
  title: `Title ${slug} ${locale}`,
  prompt: `Prompt ${slug} ${locale}: explain the approach in detail.`,
  hints: ["First hint here.", "Second hint here."],
  goodAnswerOutline: ["Outline one.", "Outline two.", "Outline three."],
  pitfalls: ["Pitfall one.", "Pitfall two."],
  followUps: ["Follow up one."],
});
const card = (slug: string, snippet = false) => ({
  slug,
  kind: "language",
  topicId: "concurrency",
  languageId: "python",
  difficulty: "medium",
  snippet: snippet ? { language: "python", code: "import threading" } : null,
  copies: { en: copy(slug, "en"), ar: copy(slug, "ar") },
});
const facets = {
  total: 2,
  updatedAt: "2026-12-13T00:00:00.000Z",
  topics: [{ id: "concurrency", count: 2 }],
  languages: [{ id: "python", count: 2 }],
  kinds: [{ id: "language", count: 2 }],
  difficulties: [{ id: "medium", count: 2 }],
};
const props = (
  query: Record<string, string | string[]> = {},
  locale = "en",
) => ({
  params: Promise.resolve({ locale }),
  searchParams: Promise.resolve(query),
});

async function html(node: React.ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

beforeEach(() => {
  mocks.deck.mockReset();
  mocks.facets.mockReset();
  mocks.facets.mockResolvedValue(facets);
  mocks.deck.mockResolvedValue({
    cards: [card("py-gil", true), card("py-asyncio")],
    total: 2,
    page: 1,
    pageCount: 1,
  });
});

describe("prompt 68 flashcards route", () => {
  it("is a static segment beside the question detail route", () => {
    const dir = path.resolve(__dirname, "..");
    expect(existsSync(path.join(dir, "flashcards", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(dir, "[slug]", "page.tsx"))).toBe(true);
    expect(
      readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort(),
    ).toEqual(["[slug]", "flashcards"]);
  });

  it("puts the <h1> and the first card's front in the raw HTML", async () => {
    const markup = await html(await Page(props()));
    expect(markup).toMatch(/<h1[^>]*>Practice question flashcards<\/h1>/);
    expect(markup).toContain('data-flashcard="py-gil"');
    expect(markup).toContain("Title py-gil en");
    expect(markup).toContain("Prompt py-gil en");
    expect(markup).toMatch(/<pre[^>]*dir="ltr"[^>]*>.*import threading/s);
    expect(markup).toContain("data-original-question-label");
    expect(markup).toContain("Medium (PrepKit&#x27;s estimate)");
    expect(markup).toContain("data-flashcard-note");
    expect(markup).toContain("do not measure your skill or predict any hiring");
    // A deck reads approved PrepKit-written questions only, 30 at a time.
    expect(mocks.deck).toHaveBeenCalledWith({ page: 1, size: 30 });
  });

  it("passes filters to the deck and shows an empty state with a reset link", async () => {
    mocks.deck.mockResolvedValue({
      cards: [],
      total: 0,
      page: 1,
      pageCount: 1,
    });
    const markup = await html(
      await Page(props({ topic: "concurrency", difficulty: "hard" })),
    );
    expect(mocks.deck).toHaveBeenCalledWith({
      topic: "concurrency",
      difficulty: "hard",
      page: 1,
      size: 30,
    });
    expect(markup).toContain("No practice questions match these filters");
    expect(markup).toContain('href="/en/questions/practice/flashcards"');
    expect(markup).not.toContain("data-flashcard-deck");
  });

  it("keeps the bare page public and filtered or paged views utility", async () => {
    const bare = await generateMetadata(props());
    expect(bare.robots).toEqual({ index: true, follow: true });
    expect(bare.alternates?.canonical).toBe(
      "/en/questions/practice/flashcards",
    );
    for (const query of [
      { topic: "concurrency" },
      { page: "2" },
      { kind: "x" },
    ] as Record<string, string>[]) {
      const view = await generateMetadata(props(query));
      expect(view.robots).toMatchObject({ index: false, follow: true });
      expect(view.alternates?.canonical).toBe(
        "/en/questions/practice/flashcards",
      );
    }
  });

  it("renders Arabic copy RTL-safe with the snippet still LTR", async () => {
    const markup = await html(await Page(props({}, "ar")));
    expect(markup).toMatch(/<h1[^>]*>بطاقات أسئلة التدريب<\/h1>/);
    expect(markup).toContain("Title py-gil ar");
    expect(markup).toMatch(/<pre[^>]*dir="ltr"/);
    expect(markup).not.toMatch(/\b(?:ml|mr|pl|pr)-\d|text-(?:left|right)\b/);
  });
});
