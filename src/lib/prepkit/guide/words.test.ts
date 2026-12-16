// Prompt 71 P7.2: the guide's words, read from the real catalogs.
import { readFileSync } from "node:fs";

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import {
  GET,
  generateStaticParams,
} from "@/app/api/prepkit/guide-words/[locale]/route";
import { locales } from "@/lib/i18n/config";
import { LIVE_GUIDES } from "./catalogue";
import { GUIDE_TOPIC_IDS, LIVE_GUIDE_IDS } from "./ids";
import { GUIDE_GROUPS } from "./topics";
import {
  GUIDE_NAMESPACE,
  type GuideTranslator,
  guideGroupName,
  guideKey,
  guideResultKey,
  guideScreenName,
  guideSearchOptions,
  guideSearchShortcut,
  guideStepKeys,
  guideTopicKeywords,
  guideTopicSummary,
  guideTopicTitle,
} from "./words";

const translator = (locale: string) =>
  createTranslator({
    locale,
    messages: JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")),
    namespace: GUIDE_NAMESPACE as never,
  }) as unknown as GuideTranslator;

describe.each([...locales])("guide words in %s", (locale) => {
  const t = translator(locale);

  it("names every topic and group and splits its keywords", () => {
    for (const id of GUIDE_TOPIC_IDS) {
      expect(t.has(`topics.${id}.title`)).toBe(true);
      expect(guideTopicTitle(t, id)).not.toBe("");
      expect(guideTopicSummary(t, id)).not.toBe("");
      const keywords = guideTopicKeywords(t, id);
      expect(keywords.length).toBeGreaterThan(1);
      for (const word of keywords) expect(word).not.toMatch(/[,،、，]/);
    }
    for (const group of GUIDE_GROUPS)
      expect(guideGroupName(t, group)).not.toBe("");
  });

  it("has a title and a sentence for every live step", () => {
    for (const id of LIVE_GUIDE_IDS)
      for (const step of LIVE_GUIDES[id]?.steps ?? []) {
        const keys = guideStepKeys(t, id, step);
        expect(t.has(keys.title), `${id} ${keys.title}`).toBe(true);
        expect(t.has(keys.text), `${id} ${keys.text}`).toBe(true);
      }
  });

  it("carries the search's own words", () => {
    const options = guideSearchOptions(t);
    expect(options.ignore?.length).toBeGreaterThan(0);
    expect(options.unsupportedTerms("voice").length).toBeGreaterThan(0);
  });
});

describe("guide word helpers", () => {
  const t = translator("en");

  it("finds a result sentence only where there is one", () => {
    for (const id of LIVE_GUIDE_IDS) {
      const key = guideResultKey(t, id);
      if (key) expect(t.has(key)).toBe(true);
    }
    const none = Object.assign((key: string) => key, { has: () => false });
    expect(guideResultKey(none, "find-a-resource")).toBeNull();
  });

  it("names a step's screen by its route", () => {
    expect(guideScreenName(t, undefined)).toBeNull();
    expect(guideScreenName(t, "/pricing")).toBeNull();
    const search = guideScreenName(t, "/search?q=x");
    const roadmap = guideScreenName(t, "/roadmaps/backend");
    const picker = guideScreenName(t, "/roadmaps/start");
    expect(new Set([search, roadmap, picker]).size).toBe(3);
    expect(guideScreenName(t, "/member")).toBe(
      t(guideKey("prepkit.guide.screens.overview")),
    );
  });

  it("shows the platform's own shortcut", () => {
    expect(guideSearchShortcut("MacIntel")).toBe("⌘K");
    expect(guideSearchShortcut("Linux x86_64")).toBe("Ctrl K");
    expect(guideSearchShortcut()).toMatch(/K$/);
  });
});

describe("GET /api/prepkit/guide-words/[locale]", () => {
  const get = (locale: string) =>
    GET(new Request("http://localhost/x"), {
      params: Promise.resolve({ locale }),
    });

  it("serves only the guide's namespace, cacheable, for each locale", async () => {
    expect(generateStaticParams()).toEqual(
      locales.map((locale) => ({ locale })),
    );
    for (const locale of locales) {
      const response = await get(locale);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("public");
      const body = await response.json();
      expect(Object.keys(body)).toEqual(["prepkit"]);
      expect(Object.keys(body.prepkit)).toEqual(["guide"]);
      expect(Object.keys(body.prepkit.guide.topics)).toHaveLength(
        GUIDE_TOPIC_IDS.length,
      );
    }
  });

  it("is a 404 for anything that is not a locale", async () => {
    expect((await get("../en")).status).toBe(404);
  });
});
