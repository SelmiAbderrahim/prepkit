// @vitest-environment node
//
// Prompt 64 P0-3, kept by the prompt 66 timeline: for every roadmap PrepKit
// publishes, the header total, the progress denominator, the step list the
// "Continue" action and step nav walk, and the number of rendered step rows
// are the same number; every group counter equals the steps rendered inside
// that group; the root renders as the "Before you start" card with no
// number or mark-done action; steps are numbered 1..N with unique anchors;
// and every node renders inside its parent.
import { JSDOM } from "jsdom";
import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.browser";
import { describe, expect, it, vi } from "vitest";

import {
  roadmapChecklistModel,
  roadmapStepCount,
  roadmapSteps,
} from "@/lib/prepkit/roadmap-steps";
import type { PublicRoadmapNode } from "@/server/prepkit/roadmaps";
import { allRoadmaps } from "@/test/roadmap-integrity";

vi.mock("next-intl/server", () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string, values?: { count?: number }) =>
      `${namespace}.${key}${values?.count === undefined ? "" : `:${values.count}`}`,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("./member-roadmap-additions", () => ({
  MemberRoadmapAdditions: () => null,
}));
vi.mock("./roadmap-progress", () => ({
  RoadmapProgressProvider: ({
    nodeIds,
    steps,
    children,
  }: {
    nodeIds: string[];
    steps: { id: string; number: number; anchor: string }[];
    children: ReactNode;
  }) => (
    <div
      data-provider-total={nodeIds.length}
      data-steps={steps.map((step) => step.id).join("|")}
      data-numbers={steps.map((step) => step.number).join("|")}
      data-anchors={steps.map((step) => step.anchor).join("|")}
    >
      {children}
    </div>
  ),
  ProgressSummary: ({ total }: { total: number }) => (
    <p data-header-total={total} />
  ),
  StickyProgress: ({ total }: { total: number }) => (
    <p data-sticky-total={total} />
  ),
  TimelineStep: ({
    nodeId,
    children,
  }: {
    nodeId: string;
    children: ReactNode;
  }) => <li data-timeline-step={nodeId}>{children}</li>,
  ResourceDisclosure: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  StepNav: () => null,
  ExpandAllToggle: () => null,
  // Prompt 68: a plain group item and no path toggle in these specs.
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
  StarterPathToggle: () => null,
}));

import { RoadmapChecklist } from "./roadmap-checklist";

async function render(root: PublicRoadmapNode) {
  const stream = await renderToReadableStream(
    await RoadmapChecklist({ locale: "en", roadmapId: "roadmap", root }),
  );
  await stream.allReady;
  return new JSDOM(await new Response(stream).text()).window.document;
}

const css = (value: string) => value.replaceAll('"', '\\"');

/** The element a node renders as: its step row or its group. */
function elementFor(doc: Document, id: string) {
  const v = css(id);
  return (
    doc.querySelector(`[data-roadmap-group="${v}"]`) ??
    doc.querySelector(`[data-timeline-step="${v}"]`) ??
    null
  );
}

const roadmaps = allRoadmaps();

describe("roadmap integrity across every published roadmap (prompt 64 P0-3)", () => {
  it("covers the PrepKit, Grind 75, Coding Interview University and DataBurst roadmaps", () => {
    const slugs = roadmaps.map((roadmap) => roadmap.slug);
    expect(slugs).toEqual(
      expect.arrayContaining([
        "system-design-fundamentals",
        "behavioral-star-interviews",
        "grind-75-by-topic",
        "README.md",
        "roadmap.yaml",
        "cloud-roadmap.yaml",
      ]),
    );
    expect(roadmaps.length).toBeGreaterThanOrEqual(17);
  });

  it.each(roadmaps.map((roadmap) => [roadmap.slug, roadmap] as const))(
    "%s: header = denominator = step rows, groups count their steps",
    async (_slug, roadmap) => {
      const doc = await render(roadmap.root);
      const model = roadmapChecklistModel(roadmap.root);
      const boxes = [...doc.querySelectorAll("[data-timeline-step]")].map(
        (row) => row.getAttribute("data-timeline-step"),
      );
      const total = roadmapStepCount(roadmap.root);
      expect(total).toBeGreaterThan(0);
      expect(boxes).toHaveLength(total);
      expect(boxes).toEqual(model.stepIds);
      expect(
        Number(
          doc
            .querySelector("[data-header-total]")
            ?.getAttribute("data-header-total"),
        ),
      ).toBe(total);
      expect(
        Number(
          doc
            .querySelector("[data-provider-total]")
            ?.getAttribute("data-provider-total"),
        ),
      ).toBe(total);
      expect(
        Number(
          doc
            .querySelector("[data-sticky-total]")
            ?.getAttribute("data-sticky-total"),
        ),
      ).toBe(total);
      // The root is the "Before you start" card, never a step.
      expect(boxes).not.toContain(roadmap.root.id);
      expect(
        doc.querySelector("[data-roadmap-intro] [data-mark-step]"),
      ).toBeNull();
      expect(doc.querySelector("[data-roadmap-intro]")?.textContent).toContain(
        roadmap.root.title,
      );
      // "Continue" and the step nav walk the same steps in the same order,
      // numbered 1..N with one unique anchor each.
      const provider = doc.querySelector("[data-provider-total]");
      expect(provider?.getAttribute("data-steps")).toBe(
        model.stepIds.join("|"),
      );
      expect(provider?.getAttribute("data-numbers")).toBe(
        model.stepIds.map((_, index) => index + 1).join("|"),
      );
      const anchors = provider?.getAttribute("data-anchors")?.split("|") ?? [];
      expect(new Set(anchors).size).toBe(total);
      // Each group counter equals the step rows rendered inside it.
      for (const group of doc.querySelectorAll("[data-roadmap-group]")) {
        expect(Number(group.getAttribute("data-count"))).toBe(
          group.querySelectorAll("[data-timeline-step]").length,
        );
      }
      // Every non-root node renders inside its parent's element.
      const visit = (node: PublicRoadmapNode, parent: PublicRoadmapNode) => {
        const own = elementFor(doc, node.id);
        expect(own, `${node.title} rendered`).not.toBeNull();
        if (parent !== roadmap.root)
          expect(
            elementFor(doc, parent.id)?.contains(own as Node),
            `${node.title} under ${parent.title}`,
          ).toBe(true);
        for (const child of node.children) visit(child, node);
      };
      for (const child of roadmap.root.children) visit(child, roadmap.root);
      // Nothing with children is ever tickable.
      for (const step of roadmapSteps(roadmap.root))
        expect(step.children).toHaveLength(0);
    },
  );
});
