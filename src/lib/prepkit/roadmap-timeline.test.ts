import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { definitionRoadmaps, derivedRoadmaps } from "@/test/roadmap-integrity";

import { roadmapSteps } from "./roadmap-steps";
import type { StepTreeNode } from "./roadmap-steps";
import {
  afterMarkedDone,
  allSourcesFreeAndOpen,
  collapseAll,
  currentStepId,
  descriptionRepeatsOutcome,
  expandAll,
  heroAction,
  isOpenLicense,
  mergeAboutSections,
  openOnly,
  pickActiveStep,
  resolveStepHash,
  revealStep,
  stepAnchor,
  stepSlug,
  stepStatus,
  timelineGroups,
  timelineSteps,
  toggleOpen,
  totalEffortHours,
} from "./roadmap-timeline";

const node = (
  id: string,
  title: string,
  children: StepTreeNode[] = [],
): StepTreeNode => ({ id, title, children });

const backend = node("root", "Backend interview preparation", [
  node("a", "Coding round basics"),
  node("b", "API design"),
  node("c", "Databases and SQL"),
]);

const nested = node("root", "FDE", [
  node("g1", "Customer discovery", [
    node("s1", "Scoping"),
    node("s2", "Demos"),
  ]),
  node("s3", "Solo step"),
  node("g2", "Delivery", [node("g3", "Deep", [node("s4", "Rollout")])]),
]);

describe("step anchors (prompt 66 4.10)", () => {
  it("slugifies titles to readable ASCII", () => {
    expect(stepSlug("Databases and SQL")).toBe("databases-and-sql");
    expect(stepSlug("  C++ / Rust: ownership!  ")).toBe("c-rust-ownership");
    expect(stepSlug("Résumé & Café")).toBe("resume-cafe");
    expect(stepSlug("高可用")).toBe("");
  });

  it("caps long slugs at a word boundary", () => {
    const slug = stepSlug(
      "Concurrency and operating systems with a very long tail of words here",
    );
    expect(slug.length).toBeLessThanOrEqual(48);
    expect(slug.endsWith("-")).toBe(false);
    expect(slug.startsWith("concurrency-and-operating-systems")).toBe(true);
  });

  it("prefixes the position, so anchors are unique", () => {
    expect(stepAnchor(3, "Databases and SQL")).toBe("step-3-databases-and-sql");
    expect(stepAnchor(4, "高可用")).toBe("step-4");
    const steps = timelineSteps(
      node("r", "R", [node("x", "Same"), node("y", "Same")]),
    );
    expect(new Set(steps.map((step) => step.anchor)).size).toBe(2);
  });

  it("numbers steps continuously in page order, never the root", () => {
    expect(timelineSteps(backend).map((s) => [s.number, s.anchor])).toEqual([
      [1, "step-1-coding-round-basics"],
      [2, "step-2-api-design"],
      [3, "step-3-databases-and-sql"],
    ]);
    const steps = timelineSteps(nested);
    expect(steps.map((s) => [s.id, s.number, s.groupId, s.sectionId])).toEqual([
      ["s1", 1, "g1", "g1"],
      ["s2", 2, "g1", "g1"],
      ["s3", 3, null, null],
      ["s4", 4, "g3", "g2"],
    ]);
  });

  it("lists groups, nested ones included, with their step ids", () => {
    expect(timelineGroups(nested)).toEqual([
      { id: "g1", title: "Customer discovery", stepIds: ["s1", "s2"] },
      { id: "g2", title: "Delivery", stepIds: ["s4"] },
      { id: "g3", title: "Deep", stepIds: ["s4"] },
    ]);
  });

  it("gives every published roadmap unique anchors and N numbered steps", () => {
    for (const roadmap of [...definitionRoadmaps(), ...derivedRoadmaps()]) {
      const steps = timelineSteps(roadmap.root);
      expect(steps.length).toBe(roadmapSteps(roadmap.root).length);
      expect(new Set(steps.map((step) => step.anchor)).size).toBe(steps.length);
      expect(steps.map((step) => step.number)).toEqual(
        steps.map((_, index) => index + 1),
      );
    }
  });
});

describe("resolveStepHash", () => {
  const steps = timelineSteps(backend);
  it("resolves readable anchors with or without '#'", () => {
    expect(resolveStepHash("#step-3-databases-and-sql", steps)).toBe("c");
    expect(resolveStepHash("step-2-api-design", steps)).toBe("b");
  });
  it("resolves legacy roadmap-node anchors to the same step", () => {
    expect(resolveStepHash("#roadmap-node-c", steps)).toBe("c");
    expect(resolveStepHash("#roadmap-node-missing", steps)).toBeNull();
  });
  it("falls back to the number when the slug changed", () => {
    expect(resolveStepHash("#step-1-old-title", steps)).toBe("a");
    expect(resolveStepHash("#step-1", steps)).toBe("a");
    expect(resolveStepHash("#step-9-nope", steps)).toBeNull();
  });
  it("ignores unrelated and malformed fragments", () => {
    expect(resolveStepHash("#license-text-mit", steps)).toBeNull();
    expect(resolveStepHash("#", steps)).toBeNull();
    expect(resolveStepHash("#%E0%A4%A", steps)).toBeNull();
  });
});

describe("totalEffortHours", () => {
  it("sums reviewed step estimates", () => {
    expect(
      totalEffortHours(
        [10, 3, 6, 3, 5, 5, 3, 2, 3, 2].map((h) => ({ effortHours: h })),
      ),
    ).toBe(42);
  });
  it("is null when any step lacks a value, or there are no steps", () => {
    expect(
      totalEffortHours([{ effortHours: 2 }, { effortHours: null }]),
    ).toBeNull();
    expect(totalEffortHours([{ effortHours: 0 }])).toBeNull();
    expect(totalEffortHours([])).toBeNull();
  });
});

describe("allSourcesFreeAndOpen", () => {
  it("needs every resource free with a recorded open license", () => {
    expect(
      allSourcesFreeAndOpen([
        { priceModel: "free", license: "mit" },
        { priceModel: "free", license: "cc-by-4.0" },
      ]),
    ).toBe(true);
  });
  it("is false for a paid, unknown-price or unlicensed resource", () => {
    expect(
      allSourcesFreeAndOpen([
        { priceModel: "free", license: "mit" },
        { priceModel: "freemium", license: "mit" },
      ]),
    ).toBe(false);
    expect(allSourcesFreeAndOpen([{ license: "mit" }])).toBe(false);
    expect(allSourcesFreeAndOpen([{ priceModel: "free", license: null }])).toBe(
      false,
    );
    expect(
      allSourcesFreeAndOpen([
        { priceModel: "free", license: "non-redistributable" },
      ]),
    ).toBe(false);
    expect(allSourcesFreeAndOpen([])).toBe(false);
  });
  it("treats only registry licenses PrepKit may redistribute as open", () => {
    expect(isOpenLicense("cc-by-sa-4.0")).toBe(true);
    expect(isOpenLicense("non-redistributable")).toBe(false);
    expect(isOpenLicense("made-up")).toBe(false);
  });
});

describe("heroAction and step status", () => {
  const ids = ["a", "b", "c"];
  it("says Start with no progress", () => {
    expect(heroAction(ids, new Set())).toEqual({ kind: "start", stepId: "a" });
  });
  it("says Continue at the first unfinished step", () => {
    expect(heroAction(ids, new Set(["a", "c"]))).toEqual({
      kind: "continue",
      stepId: "b",
    });
  });
  it("says Review when all are done, pointing at step 1", () => {
    expect(heroAction(ids, new Set(ids))).toEqual({
      kind: "review",
      stepId: "a",
    });
    expect(heroAction([], new Set())).toEqual({ kind: "none" });
  });
  it("marks done, current and to-do steps", () => {
    const done = new Set(["a"]);
    const current = currentStepId(ids, done);
    expect(current).toBe("b");
    expect(ids.map((id) => stepStatus(id, done, current))).toEqual([
      "done",
      "current",
      "todo",
    ]);
    expect(currentStepId(ids, new Set(ids))).toBeNull();
  });
});

describe("open state: one card at a time, expand all", () => {
  it("opens one card and closes the previous", () => {
    const state = toggleOpen(openOnly("a"), "b");
    expect([...state.open]).toEqual(["b"]);
    expect([...toggleOpen(state, "b").open]).toEqual([]);
  });
  it("suspends the one-open rule while expanded-all is on", () => {
    let state = expandAll(["a", "b", "c"]);
    state = toggleOpen(state, "b");
    expect([...state.open].sort()).toEqual(["a", "c"]);
    state = toggleOpen(state, "b");
    expect([...state.open].sort()).toEqual(["a", "b", "c"]);
    expect(state.all).toBe(true);
    expect(collapseAll()).toEqual({ open: new Set(), all: false });
  });
  it("moves to the next step after a step is marked done", () => {
    expect([...afterMarkedDone(openOnly("a"), "b").open]).toEqual(["b"]);
    expect([...afterMarkedDone(openOnly("c"), null).open]).toEqual([]);
    const all = expandAll(["a", "b"]);
    expect(afterMarkedDone(all, "b")).toBe(all);
  });
  it("reveals a step for a deep link without toggling it shut", () => {
    const state = openOnly("a");
    expect(revealStep(state, "a")).toBe(state);
    expect([...revealStep(state, "c").open]).toEqual(["c"]);
    expect([...revealStep(expandAll(["a"]), "c").open].sort()).toEqual([
      "a",
      "c",
    ]);
  });
});

describe("pickActiveStep (scroll-spy)", () => {
  const order = ["a", "b", "c"];
  it("picks the first visible step in page order", () => {
    expect(pickActiveStep(order, new Set(["c", "b"]), null)).toBe("b");
  });
  it("keeps the previous choice when nothing is in the band", () => {
    expect(pickActiveStep(order, new Set(), "c")).toBe("c");
    expect(pickActiveStep(order, new Set(["zz"]), null)).toBeNull();
  });
});

describe("mergeAboutSections (PR-5)", () => {
  it("renders each heading and each paragraph once", () => {
    const merged = mergeAboutSections([
      { heading: "What it covers", body: "One." },
      { heading: "How the reading list follows the steps", body: "Old prose." },
      { heading: "Gaps and limits", body: "Old gaps." },
      {
        heading: "How the reading  list follows the steps ",
        body: "Generated.",
        marker: "follows",
      },
      { heading: "gaps and limits", body: "Old gaps." },
    ]);
    expect(merged).toEqual([
      { heading: "What it covers", bodies: [{ text: "One." }] },
      {
        heading: "How the reading list follows the steps",
        bodies: [
          { text: "Old prose." },
          { text: "Generated.", marker: "follows" },
        ],
      },
      { heading: "Gaps and limits", bodies: [{ text: "Old gaps." }] },
    ]);
  });
});

describe("descriptionRepeatsOutcome (PR-6)", () => {
  it("finds near-identical sentences", () => {
    expect(
      descriptionRepeatsOutcome(
        "Describe how you would log, measure and trace a request across services.",
        "Describe how you would log, measure and trace one request across services.",
      ),
    ).toBe(true);
    expect(
      descriptionRepeatsOutcome(
        "Write joins and aggregates by hand, and explain indexes, transactions and data integrity.",
        "Write joins and aggregates by hand and explain indexes, transactions and integrity constraints.",
      ),
    ).toBe(true);
    expect(descriptionRepeatsOutcome("Plan tests.", "plan tests")).toBe(true);
  });
  it("keeps a description that adds something", () => {
    expect(
      descriptionRepeatsOutcome(
        "Explain resource naming, versioning, pagination, idempotency and how errors are reported.",
        "Design an HTTP API with clear resources, versioning, pagination, idempotency and error responses.",
      ),
    ).toBe(false);
    expect(descriptionRepeatsOutcome("Something.", null)).toBe(false);
    expect(descriptionRepeatsOutcome("", "Outcome.")).toBe(false);
  });
});

describe("About this roadmap headings on every role page (PR-5)", () => {
  type Copy = { sections: { heading: string; body: string }[] };
  const seed = JSON.parse(
    readFileSync("data/prepkit-seed/directory-pages.json", "utf8"),
  ) as {
    pages: {
      family: string;
      slug: string;
      editorial: { copies: Record<string, Copy> };
    }[];
  };
  const rolePages = seed.pages.filter((page) => page.family === "role");
  const fold = (value: string) =>
    value.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ").trim();

  it("covers the role pages in the reviewed seed", () => {
    expect(rolePages.length).toBeGreaterThanOrEqual(10);
  });

  for (const locale of ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"]) {
    it(`${locale}: editorial and generated reading headings render once`, () => {
      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      ).prepkit;
      const reading = catalog.directory.reading;
      const keyFacts = catalog.detail.sections.keyFacts as string;
      for (const page of rolePages) {
        const copy = page.editorial.copies[locale];
        expect(copy, `${page.slug} ${locale}`).toBeTruthy();
        // The page adds the generated reading paragraphs after the editorial
        // sections, under the catalog headings; production had both forms.
        const merged = mergeAboutSections([
          ...(copy as Copy).sections,
          {
            heading: reading.followsHeading,
            body: "generated",
            marker: "follows",
          },
          { heading: reading.gapsHeading, body: "generated", marker: "gaps" },
        ]);
        const headings = [
          ...merged.map((section) => section.heading),
          keyFacts,
        ];
        const folded = headings.map(fold);
        expect(
          new Set(folded).size,
          `${page.slug} ${locale}: ${headings.join(" | ")}`,
        ).toBe(folded.length);
      }
    });
  }
});
