import { createTranslator } from "next-intl";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { describe, expect, it, vi } from "vitest";

import type { PublicResource } from "@/server/prepkit/roadmaps";

import ar from "../../../../messages/ar.json";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import es from "../../../../messages/es.json";
import fr from "../../../../messages/fr.json";
import ja from "../../../../messages/ja.json";
import ru from "../../../../messages/ru.json";
import zh from "../../../../messages/zh.json";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ locale, namespace }: { locale: string; namespace: string }) =>
    (key: string, values?: { hours?: number }) =>
      `${locale}:${namespace}.${key}${values?.hours ? `:${values.hours}` : ""}`,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: ComponentPropsWithoutRef<"a"> & { prefetch?: boolean }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("./member-roadmap-additions", () => ({
  MemberRoadmapAdditions: () => <p data-member-roadmap-additions />,
}));
// Prompt 66: the client leaves are stubbed; the provider hands its step
// list to the stubbed steps so the server markup can be asserted.
const timeline = vi.hoisted(() => ({
  steps: [] as { id: string; title: string; number: number; anchor: string }[],
}));
vi.mock("./roadmap-progress", () => ({
  RoadmapProgressProvider: ({
    steps,
    starterIds,
    children,
  }: {
    steps: typeof timeline.steps;
    starterIds?: string[];
    children: ReactNode;
  }) => {
    timeline.steps = steps;
    return (
      <div data-starter-ids={(starterIds ?? []).join("|")}>{children}</div>
    );
  },
  ProgressSummary: ({ total }: { total: number }) => <p>total {total}</p>,
  TimelineStep: ({
    nodeId,
    level,
    meta,
    badge,
    children,
  }: {
    nodeId: string;
    level: number;
    meta?: string;
    badge?: ReactNode;
    children: ReactNode;
  }) => {
    const step = timeline.steps.find((item) => item.id === nodeId);
    return (
      <li id={step?.anchor} data-step={step?.number} data-level={level}>
        <span>{step?.title}</span>
        <span data-meta>{meta}</span>
        {badge}
        {children}
      </li>
    );
  },
  // Prompt 68: the provider's starter ids and the toggle's hint, as markup.
  StarterPathToggle: ({ hint }: { hint?: string }) => (
    <fieldset data-starter-toggle data-hint={hint} />
  ),
  TimelineGroupItem: ({
    nodeId,
    count,
    className,
    children,
  }: {
    nodeId: string;
    count: number;
    className?: string;
    children: ReactNode;
  }) => (
    <li className={className} data-roadmap-group={nodeId} data-count={count}>
      {children}
    </li>
  ),
  ResourceDisclosure: ({ children }: { children: ReactNode }) => (
    <div data-resource-details>{children}</div>
  ),
  StepNav: () => <ol data-step-nav />,
  ExpandAllToggle: () => <button type="button">expand</button>,
  StickyProgress: () => null,
}));

import { RoadmapChecklist } from "./roadmap-checklist";

async function html(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

describe("roadmap checklist server composition", () => {
  it.each([
    ["en", "about 1 hour", "about 2 hours"],
    ["es", "unas 1 hora", "unas 2 horas"],
    ["fr", "environ 1 heure", "environ 2 heures"],
    ["de", "etwa 1 Stunde", "etwa 2 Stunden"],
    ["ar", "نحو ساعة واحدة", "نحو ساعتين"],
    ["ru", "около 1 часа", "около 2 часов"],
    ["zh", "约 1 小时", "约 2 小时"],
    ["ja", "約1時間", "約2時間"],
  ] as const)("formats the real %s effort ICU message", (locale, one, two) => {
    const catalogs = { en, es, fr, de, ar, ru, zh, ja };
    const t = createTranslator({
      locale,
      messages: catalogs[locale],
      namespace: "prepkit.detail.progress",
    });
    expect(t("effortAdvice", { hours: 1 })).toBe(one);
    expect(t("effortAdvice", { hours: 2 })).toBe(two);
  });

  it.each([
    ["en", "ltr"],
    ["ar", "rtl"],
  ] as const)(
    "renders recursive resources in %s %s chrome",
    async (locale, dir) => {
      const markup = await html(
        await RoadmapChecklist({
          locale,
          roadmapId: "34000000-0000-4000-8000-000000000401",
          root: {
            id: "34000000-0000-4000-8000-000000000402",
            title: "Root step",
            directAnswer: "Start with the root.",
            resources: [
              {
                id: "r1",
                resourceType: "listing",
                slug: "inside",
                url: null,
                title: "Internal listing",
              },
              {
                id: "r2",
                resourceType: "question",
                slug: "question",
                url: null,
                title: "Internal question",
              },
              {
                id: "r3",
                resourceType: "external",
                slug: null,
                url: "https://example.invalid/resource",
                title: "External resource",
              },
              {
                id: "r4",
                resourceType: "external",
                slug: null,
                url: "javascript:bad",
                title: "Unsafe resource",
              },
              {
                id: "r5",
                resourceType: "external",
                slug: null,
                url: null,
                title: "Plain resource",
              },
              {
                id: "r6",
                resourceType: "external",
                slug: null,
                url: "not a URL",
                title: "Malformed resource",
              },
            ],
            children: [
              {
                id: "34000000-0000-4000-8000-000000000403",
                title: "Child step",
                directAnswer: "Continue with the child.",
                resources: [],
                children: [],
              },
            ],
          } as never,
        }),
      );
      expect(markup).toContain(`dir="${dir}"`);
      // Prompt 64 P0-3: the root is the introduction, so one step remains.
      expect(markup).toMatch(/total\s*(?:<!-- -->)?1/);
      expect(markup).toContain(`/${locale}/listings/inside`);
      expect(markup).toContain(`/${locale}/questions/question`);
      expect(markup).toContain("https://example.invalid/resource");
      expect(markup).not.toContain("javascript:bad");
      expect(markup).toContain("Unsafe resource");
      expect(markup).toContain("Malformed resource");
      expect(markup).toContain("Child step");
      // The step is numbered and anchored; the root is the intro card.
      expect(markup).toContain('id="step-1-child-step"');
      expect(markup).toContain("data-roadmap-intro");
      expect(markup).not.toContain('type="checkbox"');
    },
  );

  it.each([
    ["en", "en", "ltr"],
    ["es", "es", "ltr"],
    ["fr", "fr", "ltr"],
    ["de", "de", "ltr"],
    ["ar", "ar", "rtl"],
    ["ru", "ru", "ltr"],
    ["zh", "zh-Hans", "ltr"],
    ["ja", "ja", "ltr"],
  ] as const)(
    "renders reviewed outcome and effort advice for %s with %s direction",
    async (locale, languageTag, dir) => {
      const translations = {
        es: "Resultado revisado en español.",
        fr: "Résultat révisé en français.",
        de: "Geprüftes Ergebnis auf Deutsch.",
        ar: "نتيجة تعليمية تمت مراجعتها باللغة العربية.",
        ru: "Проверенный результат обучения на русском языке.",
        zh: "经过审核的中文学习目标。",
        ja: "確認済みの日本語学習目標。",
      };
      const markup = await html(
        await RoadmapChecklist({
          locale,
          roadmapId: "34000000-0000-4000-8000-000000000411",
          root: {
            id: "34000000-0000-4000-8000-000000000412",
            title: "Reviewed root",
            position: 0,
            directAnswer: "Start with the reviewed root.",
            learningOutcome: "Reviewed English learning outcome.",
            learningOutcomeLocales: translations,
            effortHours: 2,
            resources: [],
            children: [],
          },
        }),
      );
      const expected =
        locale === "en"
          ? "Reviewed English learning outcome."
          : translations[locale];
      expect(markup).toContain(`lang="${languageTag}"`);
      expect(markup).toContain(`dir="${dir}"`);
      expect(markup).toContain(expected);
      expect(markup).toContain(
        `${locale}:prepkit.detail.progress.effortAdvice:2`,
      );
    },
  );

  it("marks an untranslated Arabic outcome as English while keeping Arabic chrome RTL", async () => {
    const markup = await html(
      await RoadmapChecklist({
        locale: "ar",
        roadmapId: "34000000-0000-4000-8000-000000000421",
        root: {
          id: "34000000-0000-4000-8000-000000000422",
          title: "Fallback root",
          position: 0,
          directAnswer: "Start with the fallback root.",
          learningOutcome: "English fallback learning outcome.",
          learningOutcomeLocales: null,
          effortHours: 1,
          resources: [],
          children: [],
        },
      }),
    );
    expect(markup).toContain('lang="ar" dir="rtl"');
    expect(markup).toContain(
      '<dd class="inline" lang="en" dir="auto">English fallback learning outcome.</dd>',
    );
  });
});

describe("roadmap step text and progress copy (prompt 62 P1-30)", () => {
  it("lists a step's PrepKit practice questions under Check yourself (prompt 64 P1-2)", async () => {
    const markup = await html(
      await RoadmapChecklist({
        locale: "ja",
        roadmapId: "34000000-0000-4000-8000-000000000501",
        root: {
          id: "34000000-0000-4000-8000-000000000502",
          title: "Root",
          directAnswer: "Introduction.",
          position: 0,
          learningOutcome: null,
          learningOutcomeLocales: null,
          effortHours: null,
          resources: [],
          children: [
            {
              id: "34000000-0000-4000-8000-000000000503",
              title: "Scale one step at a time",
              directAnswer: "Grow the design as load grows.",
              position: 1,
              learningOutcome: null,
              learningOutcomeLocales: null,
              effortHours: null,
              resources: [],
              practice: [
                {
                  slug: "public-api-rate-limiter-design",
                  difficulty: "easy",
                  titles: { en: "Rate limiter", ja: "レート制限" },
                },
              ],
              children: [],
            },
          ],
        },
      }),
    );
    expect(markup).toContain("data-check-yourself");
    expect(markup).toContain("ja:prepkit.detail.progress.checkYourself");
    expect(markup).toContain(
      'href="/ja/questions/practice/public-api-rate-limiter-design"',
    );
    expect(markup).toContain("レート制限");
  });

  it("shows a linked listing's why-listed, summary and one license line under Details (prompt 64 P1-3)", async () => {
    const step = (id: string, resources: PublicResource[]) => ({
      id,
      title: `Step ${id}`,
      directAnswer: "Do the step.",
      position: 1,
      learningOutcome: null,
      learningOutcomeLocales: null,
      effortHours: null,
      resources,
      children: [],
    });
    const markup = await html(
      await RoadmapChecklist({
        locale: "en",
        roadmapId: "34000000-0000-4000-8000-000000000601",
        root: {
          id: "34000000-0000-4000-8000-000000000602",
          title: "Root",
          directAnswer: "Introduction.",
          position: 0,
          learningOutcome: null,
          learningOutcomeLocales: null,
          effortHours: null,
          resources: [],
          children: [
            step("34000000-0000-4000-8000-000000000603", [
              {
                id: "mit",
                resourceType: "listing",
                position: 0,
                slug: "mit-guide",
                url: "https://example.invalid/guide",
                title: "MIT guide",
                license: "mit",
                description: "Source description of the MIT guide.",
                sourceRepo: "fixture/repo",
                attribution: {
                  party: "Guide Author",
                  sourceUrl: "https://example.invalid/source",
                },
                reason: "Backs this step.",
              },
              {
                id: "link-only",
                resourceType: "listing",
                position: 1,
                slug: "link-only",
                url: "https://roadmap.sh/backend",
                title: "Link-only page",
                license: null,
                description: "Must not render.",
                attribution: { party: "roadmap.sh" },
              },
              {
                id: "share-alike",
                resourceType: "listing",
                position: 2,
                slug: "sa",
                url: "https://example.invalid/sa",
                title: "Share-alike page",
                license: "cc-by-sa-4.0",
                description: "Share-alike body stays on its listing page.",
                editorialSummaries: { en: "PrepKit's own summary." },
                attribution: { party: "SA Author" },
              },
            ]),
          ],
        },
      }),
    );
    expect(markup.match(/<div data-resource-details/g)).toHaveLength(3);
    expect(markup).toContain("Backs this step.");
    expect(markup).toContain("Source description of the MIT guide.");
    expect(markup).toContain('href="https://example.invalid/source"');
    expect(markup).toContain("Guide Author");
    expect(markup).not.toContain("Must not render.");
    expect(markup).not.toContain("Share-alike body stays");
    expect(markup).toContain("PrepKit&#x27;s own summary.");
  });

  it("hides template location filler but keeps real descriptions", async () => {
    const filler =
      "“AWS EC2” is a step under Compute in the Cloud Data Engineering roadmap.";
    const markup = await html(
      await RoadmapChecklist({
        locale: "en",
        roadmapId: "34000000-0000-4000-8000-000000000421",
        root: {
          id: "34000000-0000-4000-8000-000000000422",
          title: "Compute",
          directAnswer:
            "The Cloud Data Engineering roadmap starts with “Compute”. It covers EC2, Lambda.",
          resources: [],
          children: [
            {
              id: "34000000-0000-4000-8000-000000000423",
              title: "AWS EC2",
              directAnswer: filler,
              resources: [],
              children: [],
            },
            {
              id: "34000000-0000-4000-8000-000000000424",
              title: "Real step",
              directAnswer: "Provision a VM and size it for the workload.",
              resources: [],
              children: [],
            },
          ],
        } as never,
      }),
    );
    expect(markup).not.toContain("is a step under");
    expect(markup).not.toContain("roadmap starts with");
    // The real sub-topic list after the template sentence stays.
    expect(markup).toContain("It covers EC2, Lambda.");
    expect(markup).toContain("Provision a VM and size it for the workload.");
    expect(markup).toContain("AWS EC2");
  });

  it.each([
    ["en", "1 of 269 steps done (<1%)"],
    ["es", "1 de 269 pasos hechos (menos del 1 %)"],
    ["fr", "1 étapes terminées sur 269 (moins de 1 %)"],
    ["de", "1 von 269 Schritten erledigt (unter 1 %)"],
    ["ru", "Выполнено шагов: 1 из 269 (менее 1 %)"],
    ["zh", "已完成 1/269 步（不到 1%）"],
    ["ja", "269 ステップ中 1 ステップ完了（1%未満）"],
  ] as const)(
    "reads below one percent as a localized <1%% in %s",
    (locale, expected) => {
      const catalogs = { en, es, fr, de, ar, ru, zh, ja };
      const t = createTranslator({
        locale,
        messages: catalogs[locale],
        namespace: "prepkit.detail.progress",
      });
      const percent = new Intl.NumberFormat(locale, { style: "percent" });
      const label = t("percentBelowOne", { percent: percent.format(0.01) });
      expect(
        t("summary", { done: 1, total: 269, percent: label }).replace(
          / | /g,
          " ",
        ),
      ).toBe(expected);
    },
  );
});

describe("prompt 68 starter badge and toggle (server markup)", () => {
  const node = (
    id: string,
    title: string,
    extra: Record<string, unknown> = {},
  ) => ({
    id,
    title,
    position: 0,
    directAnswer: `About ${title}.`,
    learningOutcome: null,
    learningOutcomeLocales: null,
    effortHours: 3,
    resources: [],
    children: [],
    ...extra,
  });
  const root = node("68300000-0000-4000-8000-000000000001", "Root", {
    children: [
      node("68300000-0000-4000-8000-000000000002", "First", { starter: true }),
      node("68300000-0000-4000-8000-000000000003", "Second"),
      node("68300000-0000-4000-8000-000000000004", "Third", { starter: true }),
    ],
  });

  it.each(["en", "ar"] as const)(
    "renders the %s badge on starter steps and passes their ids",
    async (locale) => {
      const markup = await html(
        await RoadmapChecklist({
          locale,
          roadmapId: "68300000-0000-4000-8000-000000000000",
          root: root as never,
        }),
      );
      expect(markup.match(/data-starter-badge/g)).toHaveLength(2);
      expect(markup).toContain(
        `${locale}:prepkit.detail.timeline.starterBadge`,
      );
      expect(markup).toContain(
        'data-starter-ids="68300000-0000-4000-8000-000000000002|68300000-0000-4000-8000-000000000004"',
      );
      expect(markup).toContain(
        `data-hint="${locale}:prepkit.detail.timeline.starterHint:6"`,
      );
      // Without scripts the toggle hides and every step stays rendered.
      expect(markup).toContain("[data-starter-toggle]{display:none!important}");
      expect(markup.match(/data-step=/g)).toHaveLength(3);
    },
  );

  it("renders no badge and no toggle for a derived roadmap or without starter steps", async () => {
    const derived = await html(
      await RoadmapChecklist({
        locale: "en",
        roadmapId: "68300000-0000-4000-8000-000000000000",
        root: root as never,
        origin: "derived",
      }),
    );
    expect(derived).not.toContain("data-starter-badge");
    expect(derived).not.toContain("<fieldset data-starter-toggle");
    expect(derived).toContain('data-starter-ids=""');
    const plain = await html(
      await RoadmapChecklist({
        locale: "en",
        roadmapId: "68300000-0000-4000-8000-000000000000",
        root: {
          ...root,
          children: (root.children as Record<string, unknown>[]).map(
            (child) => ({ ...child, starter: false }),
          ),
        } as never,
      }),
    );
    expect(plain).not.toContain("data-starter-badge");
    expect(plain).not.toContain("<fieldset data-starter-toggle");
  });
});
