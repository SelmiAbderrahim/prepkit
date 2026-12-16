import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { locales } from "@/lib/seo/site";

import {
  type ReadingNode,
  roadmapListingNoticeSources,
  roadmapReadingFacts,
  withResourceReasons,
} from "./roadmap-reading";

/**
 * Prompt 64 P1-3: a roadmap page's reading list is its step links. These
 * tests check the generated facts, and that no role page's editorial copy
 * still describes a separate reading list the step links contradict.
 */
type Definition = {
  slug: string;
  nodes: {
    key: string;
    parentKey: string | null;
    title: string;
    targets: { kind: string; slug: string }[];
  }[];
};
type Copy = {
  answer: string;
  sections: { heading: string; body: string }[];
  faqs: { question: string; answer: string }[];
};
const definitions = (
  JSON.parse(
    readFileSync("data/prepkit-seed/roadmap-definitions.json", "utf8"),
  ) as { roadmaps: Definition[] }
).roadmaps;
const pages = (
  JSON.parse(
    readFileSync("data/prepkit-seed/directory-pages.json", "utf8"),
  ) as {
    pages: {
      family: string;
      slug: string;
      editorial: { roadmapSlug: string | null; copies: Record<string, Copy> };
    }[];
  }
).pages;

/** A definition as the tree its seed builds: targets become resources. */
function tree(definition: Definition): ReadingNode {
  const build = (key: string): ReadingNode => {
    const node = definition.nodes.find((item) => item.key === key);
    if (!node) throw new Error(`missing ${key}`);
    return {
      id: node.key,
      title: node.title,
      resources: node.targets.map((target) => ({
        resourceType: target.kind,
        slug: target.slug,
      })),
      children: definition.nodes
        .filter((item) => item.parentKey === key)
        .map((item) => build(item.key)),
    };
  };
  const root = definition.nodes.find((node) => node.parentKey === null);
  if (!root) throw new Error(`no root in ${definition.slug}`);
  return build(root.key);
}

// Claims about a separate list that the step links now decide: absence
// ("no dedicated listing"), order ("the listings run in roadmap order") and
// counts ("none of the five listings").
const READING_CLAIM =
  /no dedicated|no listing|has no [^.]*listing|only [^.]*listing|none of the [^.]*listings|listings (?:run|follow|track)|first listings|reading list leans|this page only lists|the list (?:opens|is ordered)/i;

describe("roadmap reading facts (prompt 64 P1-3)", () => {
  const root: ReadingNode = {
    id: "root",
    title: "Root",
    resources: [
      {
        resourceType: "listing",
        slug: "intro",
        attribution: { party: "B author" },
      },
    ],
    children: [
      {
        id: "section",
        title: "Section",
        resources: [],
        children: [
          {
            id: "a",
            title: "Read step",
            resources: [
              {
                resourceType: "listing",
                slug: "guide",
                attribution: { party: "A author" },
              },
              {
                resourceType: "question",
                slug: "two-sum",
                attribution: { party: "A author" },
              },
            ],
            children: [],
          },
          { id: "b", title: "Unread step", resources: [], children: [] },
        ],
      },
    ],
  };

  it("counts steps, gaps, links, listings and sources from the tree", () => {
    const facts = roadmapReadingFacts(root);
    expect(facts).toMatchObject({
      steps: 2,
      stepsWithReading: 1,
      stepsWithout: [{ id: "b", title: "Unread step" }],
      links: 3,
      sources: [
        { party: "A author", count: 2 },
        { party: "B author", count: 1 },
      ],
    });
    expect([...facts.listingSlugs].sort()).toEqual(["guide", "intro"]);
  });

  it("lists the notice, license and party of every linked listing (prompt 65)", () => {
    const tree: ReadingNode = {
      ...root,
      resources: [
        {
          resourceType: "listing",
          slug: "intro",
          license: "mit",
          attribution: { party: " B author ", notice: "MIT notice" },
        },
      ],
      children: [
        {
          id: "s",
          title: "Step",
          resources: [
            { resourceType: "listing", slug: "bare", attribution: null },
            { resourceType: "question", slug: "q", attribution: {} },
          ],
          children: [],
        },
      ],
    };
    expect(roadmapListingNoticeSources(tree)).toEqual([
      { notice: "MIT notice", license: "mit", party: "B author" },
      { notice: null, license: null, party: null },
    ]);
  });

  it("puts the page's reason on each linked listing only", () => {
    const annotated = withResourceReasons(root, {
      guide: "Why the guide",
      "two-sum": "Never on a question",
    });
    const step = annotated.children[0]?.children[0];
    expect(step?.resources.map((resource) => resource.reason)).toEqual([
      "Why the guide",
      undefined,
    ]);
    expect(root.children[0]?.children[0]?.resources[0]?.reason).toBeUndefined();
  });

  const embedded = pages.filter(
    (page) => page.family === "role" && page.editorial.roadmapSlug,
  );

  it.each(embedded.map((page) => [page.slug, page] as const))(
    "role page %s says nothing about its reading that its data contradicts",
    (_slug, page) => {
      const definition = definitions.find(
        (item) => item.slug === page.editorial.roadmapSlug,
      );
      // An ingested roadmap without a definition carries no step links here.
      const facts = definition ? roadmapReadingFacts(tree(definition)) : null;
      const en = page.editorial.copies.en as Copy;
      for (const locale of locales) {
        const copy = page.editorial.copies[locale] as Copy;
        expect(copy.sections.length, locale).toBe(en.sections.length);
        expect(copy.faqs.length, locale).toBe(en.faqs.length);
      }
      if (!facts?.links) return;
      // The page renders its reading paragraphs from `facts`; editorial copy
      // must not repeat a claim about a separate list.
      const text = [
        en.answer,
        ...en.sections.map((section) => `${section.heading} ${section.body}`),
        ...en.faqs.map((faq) => `${faq.question} ${faq.answer}`),
      ];
      expect(text.filter((value) => READING_CLAIM.test(value))).toEqual([]);
    },
  );

  it("covers every PrepKit-written roadmap a role page embeds, with every step read", () => {
    const covered = embedded.flatMap((page) => {
      const definition = definitions.find(
        (item) => item.slug === page.editorial.roadmapSlug,
      );
      return definition ? [definition] : [];
    });
    expect(covered.length).toBeGreaterThanOrEqual(9);
    for (const definition of covered)
      expect(
        roadmapReadingFacts(tree(definition)).stepsWithout,
        definition.slug,
      ).toEqual([]);
  });
});
