import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { createTranslator } from "next-intl";
import type React from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "../../../../../../../messages/ar.json";
import en from "../../../../../../../messages/en.json";

/**
 * Prompt 68: `/[locale]/roadmaps/start`, the path picker, rendered with the
 * real catalogs. The roadmap index is stubbed with index rows of the real
 * shape; scoring, validation and copy are the shipped code.
 */
const mocks = vi.hoisted(() => ({
  index: vi.fn(),
}));
const catalogs = { en, ar } as const;

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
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
vi.mock("@/server/prepkit/roadmap-pages", () => ({
  readRoadmapIndex: mocks.index,
}));

import { HubGuide } from "@/components/prepkit/hub-guide";
import { PathPickerEntry } from "@/components/prepkit/path-picker/path-picker-page";

import Page, { generateMetadata } from "./page";

const row = (
  slug: string,
  roleId: string,
  topicId: string | null,
  extra: Record<string, unknown> = {},
) => ({
  id: `id-${slug}`,
  slug,
  title: `Title ${slug}`,
  roleId,
  topicId,
  origin: "original",
  href: `/roadmaps/${slug}`,
  linkKind: "roadmap",
  indexable: true,
  updatedAt: "2026-12-13T00:00:00.000Z",
  stepCount: 10,
  starterStepCount: 4,
  stepEffortHours: 42,
  starterEffortHours: 17,
  ...extra,
});
const items = [
  row("backend-interview-prep", "backend-engineer", null, {
    href: "/roadmaps/backend",
    linkKind: "directory",
  }),
  row("system-design-fundamentals", "backend-engineer", "system-design"),
  row("coding-interview-university-study-plan", "software-engineer", null, {
    origin: "derived",
    href: "/roadmaps/software-engineer",
    linkKind: "directory",
    starterStepCount: 0,
    stepEffortHours: null,
    starterEffortHours: null,
  }),
];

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

const valid = {
  role: "backend-engineer",
  experience: "new",
  hours: "6",
  focus: "role-skills",
};

beforeEach(() => {
  mocks.index.mockReset();
  mocks.index.mockResolvedValue({ items });
});

describe("prompt 68 path picker route", () => {
  it("is a static segment beside the dynamic roadmap route", () => {
    const dir = path.resolve(__dirname, "..");
    expect(existsSync(path.join(dir, "start", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(dir, "[slug]", "page.tsx"))).toBe(true);
    // Next.js matches a static segment before a dynamic one at the same
    // level, so `/roadmaps/start` never reaches `[slug]`. No other static
    // sibling may shadow a roadmap or role slug by accident.
    expect(
      readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort(),
    ).toEqual(["[slug]", "start"]);
  });

  it("renders the no-JS form with an <h1> in the raw HTML", async () => {
    const markup = await html(await Page(props()));
    expect(markup).toMatch(/<h1[^>]*>Find a roadmap to start with<\/h1>/);
    expect(markup).toMatch(
      /<form[^>]*action="\/en\/roadmaps\/start"[^>]*method="get"/,
    );
    for (const name of ["role", "experience", "hours", "focus"])
      expect(markup).toContain(`name="${name}"`);
    expect(markup).toContain('type="submit"');
    expect(markup).not.toContain("data-path-result");
    expect(markup).not.toContain("data-path-errors");
    // Only roles with an approved roadmap are offered.
    expect(markup).toContain('value="backend-engineer"');
    expect(markup).toContain('value="software-engineer"');
    expect(markup).not.toContain('value="ml-engineer"');
    expect(markup).toContain("PrepKit does not save your answers");
  });

  it("renders a valid result with the canonical link and an honest estimate", async () => {
    const markup = await html(await Page(props(valid)));
    expect(markup).toContain('data-path-primary=""');
    expect(markup).toContain('data-path-suggestion="backend-interview-prep"');
    // The role page URL, never a roadmap slug that 301s.
    expect(markup).toContain('href="/en/roadmaps/backend"');
    expect(markup).toContain("Starter path: 4 steps");
    // 17 starter hours at 6 a week is 3 weeks.
    expect(markup).toContain(
      "About 3 weeks at 6 hours a week, from PrepKit&#x27;s estimate of 17 hours of study.",
    );
    expect(markup).toContain("data-path-starter-hint");
    expect(markup).toContain("not a promise of any interview or job outcome");
    // The answers stay selected so the form can be changed.
    expect(markup).toMatch(
      /<input[^>]*checked=""[^>]*value="backend-engineer"/,
    );
    expect(markup).toContain("Start over");
  });

  it("says when a derived roadmap has no estimate and suggests no starter path", async () => {
    const markup = await html(
      await Page(
        props({ ...valid, role: "software-engineer", focus: "coding" }),
      ),
    );
    expect(markup).toContain(
      'data-path-suggestion="coding-interview-university-study-plan"',
    );
    expect(markup).toContain("PrepKit has no time estimate");
    expect(markup).not.toContain("data-path-starter-hint");
  });

  it("renders the empty form with an error summary for invalid answers", async () => {
    const markup = await html(
      await Page(props({ role: "astronaut", experience: "new" })),
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('href="#pk-path-role"');
    expect(markup).toContain('href="#pk-path-hours"');
    expect(markup).toContain('href="#pk-path-focus"');
    expect(markup).not.toContain('href="#pk-path-experience"');
    expect(markup).not.toContain("astronaut");
    expect(markup).not.toContain("data-path-result");
    expect(markup).toMatch(/<input[^>]*checked=""[^>]*value="new"/);
  });

  it("keeps the bare page public and a page with answers utility, canonical on the bare page", async () => {
    const bare = await generateMetadata(props());
    expect(bare.robots).toEqual({ index: true, follow: true });
    expect(bare.alternates?.canonical).toBe("/en/roadmaps/start");
    expect(bare.title).toEqual({
      absolute: "Find a roadmap to start with · PrepKit",
    });
    for (const query of [valid, { role: "x" }]) {
      const answered = await generateMetadata(props(query));
      expect(answered.robots).toMatchObject({ index: false, follow: true });
      expect(answered.alternates?.canonical).toBe("/en/roadmaps/start");
    }
  });

  it("is utility when no roadmap is readable, and renders a retry", async () => {
    mocks.index.mockRejectedValue(new Error("database offline"));
    const metadata = await generateMetadata(props());
    expect(metadata.robots).toMatchObject({ index: false });
    const markup = await html(await Page(props()));
    expect(markup).toContain("Roadmaps could not be loaded");
    expect(markup).not.toContain("database offline");
  });

  it("renders Arabic chrome with source-language roadmap titles isolated", async () => {
    const markup = await html(await Page(props(valid, "ar")));
    expect(markup).toMatch(/<h1[^>]*>اعثر على خريطة طريق تبدأ بها<\/h1>/);
    expect(markup).toContain('action="/ar/roadmaps/start"');
    expect(markup).toMatch(/<h3[^>]*lang="en"[^>]*dir="auto"[^>]*>Title /);
    expect(markup).not.toMatch(/\b(?:ml|mr|pl|pr)-\d/);
  });

  it("is linked from the roadmap index entry and the role hub guide only", async () => {
    const entry = await html(await PathPickerEntry({ locale: "en" }));
    expect(entry).toContain('href="/en/roadmaps/start"');
    expect(entry).toContain("Not sure where to start?");
    const role = await html(
      await HubGuide({ locale: "en", family: "role", showFaq: true }),
    );
    expect(role).toContain('href="/en/roadmaps/start"');
    for (const family of ["topic", "best", "company", "language"] as const) {
      const other = await html(
        await HubGuide({ locale: "en", family, showFaq: true }),
      );
      expect(other).not.toContain("/roadmaps/start");
    }
  });
});
