// Prompt 71 P7.5: the help index and topic pages, rendered from the real
// catalogs in a left-to-right and a right-to-left locale.
import { readFileSync } from "node:fs";

import { render, screen, within } from "@testing-library/react";
import { createFormatter, createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GUIDE_TOPICS_ALL,
  guideTopicById,
  guideTopicsFor,
} from "@/lib/prepkit/guide/topics";

const catalogs = {
  en: JSON.parse(readFileSync("messages/en.json", "utf8")),
  ar: JSON.parse(readFileSync("messages/ar.json", "utf8")),
} as const;
type Locale = keyof typeof catalogs;

const session = vi.hoisted(() => ({
  data: null as null | { user: { id: string } },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth-client", () => ({ useSession: () => session }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({
    locale,
    namespace,
  }: { locale: Locale; namespace: string }) =>
    createTranslator({
      locale,
      messages: catalogs[locale],
      namespace: namespace as never,
    }),
  getFormatter: async ({ locale }: { locale: Locale }) =>
    createFormatter({ locale, timeZone: "UTC" }),
}));

import HelpTopicPage, {
  generateMetadata as topicMetadata,
} from "./[slug]/page";
import HelpIndexPage, { generateMetadata as indexMetadata } from "./page";

const topicParams = (slug: string, locale: Locale = "en") => ({
  params: Promise.resolve({ locale, slug }),
});
const indexParams = (locale: Locale = "en") => ({
  params: Promise.resolve({ locale }),
});
const guide = (locale: Locale) => catalogs[locale].prepkit.guide;
const jsonLd = (container: HTMLElement) =>
  [...container.querySelectorAll('script[type="application/ld+json"]')].map(
    (node) => JSON.parse(node.textContent ?? "{}"),
  );

beforeEach(() => {
  session.data = null;
  vi.stubEnv("PREPKIT_FEATURE_TARGETED_PREP", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("help index", () => {
  it.each(["en", "ar"] as const)(
    "%s: lists every topic once, under its group, with a localized link",
    async (locale) => {
      const { container } = render(await HelpIndexPage(indexParams(locale)));
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: guide(locale).help.index.title,
        }),
      ).toBeVisible();
      for (const topic of GUIDE_TOPICS_ALL) {
        const group = container.querySelector(
          `[data-help-group="${topic.group}"]`,
        ) as HTMLElement;
        expect(
          within(group).getByRole("link", {
            name: guide(locale).topics[topic.id].title,
          }),
        ).toHaveAttribute("href", `/${locale}/help/${topic.id}`);
      }
      const list = jsonLd(container).find((d) => d["@type"] === "ItemList");
      expect(list.itemListElement).toHaveLength(GUIDE_TOPICS_ALL.length);
    },
  );

  it("leaves out a topic whose feature switch is off", async () => {
    vi.stubEnv("PREPKIT_FEATURE_TARGETED_PREP", "false");
    const { container } = render(await HelpIndexPage(indexParams()));
    expect(container.querySelector('a[href="/en/help/add-a-job"]')).toBeNull();
    expect(container.querySelectorAll("[data-help-index] a")).toHaveLength(
      guideTopicsFor({ targetedPrep: false }).length,
    );
  });

  it("is indexable and canonical", async () => {
    const metadata = await indexMetadata(indexParams("ar"));
    expect(String(metadata.alternates?.canonical)).toMatch(/\/ar\/help$/);
    expect(metadata.description).toBe(guide("ar").help.index.metaDescription);
  });
});

describe("help topic", () => {
  it.each(["en", "ar"] as const)(
    "%s: shows the written steps in order, the check date and the related topics",
    async (locale) => {
      const topic = guideTopicById("find-a-resource", { targetedPrep: true });
      if (!topic) throw new Error("topic");
      const { container } = render(
        await HelpTopicPage(topicParams(topic.id, locale)),
      );
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: guide(locale).topics[topic.id].title,
        }),
      ).toBeVisible();
      expect(
        [...container.querySelectorAll("[data-help-step]")].map((node) =>
          node.getAttribute("data-help-step"),
        ),
      ).toEqual([...topic.steps]);
      // Rich tags are rendered, never shown as text.
      expect(container.textContent).not.toContain("<ui>");
      expect(container.querySelector("[data-help-checked]")).not.toBeNull();
      for (const id of topic.related)
        expect(
          container.querySelector(`a[href="/${locale}/help/${id}"]`),
        ).not.toBeNull();
      const article = jsonLd(container).find((d) => d["@type"] === "Article");
      expect(article).toMatchObject({
        headline: guide(locale).topics[topic.id].title,
        dateModified: topic.updatedOn,
      });
    },
  );

  it("sends a visitor through sign-in and a member straight to the live guide", async () => {
    const guest = render(await HelpTopicPage(topicParams("save-a-resource")));
    const signIn = guest.container.querySelector(
      '[data-guide-help-cta="guest"]',
    );
    const href = signIn?.getAttribute("href") ?? "";
    expect(href).toMatch(/^\/en\/sign-in\?/);
    expect(decodeURIComponent(href)).toContain("guide=save-a-resource");
    guest.unmount();

    session.data = { user: { id: "member-1" } };
    const member = render(await HelpTopicPage(topicParams("save-a-resource")));
    expect(
      member.container
        .querySelector('[data-guide-help-cta="member"]')
        ?.getAttribute("href"),
    ).toMatch(/^\/en\/member.*\?guide=save-a-resource$/);
  });

  it("offers the overview instead of a live guide for the topic about guides", async () => {
    session.data = { user: { id: "member-1" } };
    const { container } = render(
      await HelpTopicPage(topicParams("let-the-app-guide-you")),
    );
    expect(
      screen.getByRole("heading", {
        name: guide("en").help.topic.launcherTitle,
      }),
    ).toBeVisible();
    expect(container.querySelector("[data-guide-help-cta]")).toHaveAttribute(
      "href",
      "/en/member",
    );
  });

  it("is a 404 for an unknown topic and for one whose switch is off", async () => {
    await expect(HelpTopicPage(topicParams("nope"))).rejects.toThrow(
      "not-found",
    );
    expect(await topicMetadata(topicParams("nope"))).toEqual({});
    vi.stubEnv("PREPKIT_FEATURE_TARGETED_PREP", "false");
    await expect(HelpTopicPage(topicParams("add-a-job"))).rejects.toThrow(
      "not-found",
    );
  });

  it("has its own title, description and canonical", async () => {
    const metadata = await topicMetadata(topicParams("add-a-job"));
    expect(String(metadata.alternates?.canonical)).toMatch(
      /\/en\/help\/add-a-job$/,
    );
    expect(metadata.description).toBe(guide("en").topics["add-a-job"].summary);
  });
});
