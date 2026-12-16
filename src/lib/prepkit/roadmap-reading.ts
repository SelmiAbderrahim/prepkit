import { roadmapSteps } from "./roadmap-steps";

/**
 * One source of truth for a roadmap's reading (prompt 64 P1-3).
 *
 * The reading a roadmap links lives on its nodes, mostly its steps. A role
 * page used to show a second, hand-picked "Resources" list and hand-written
 * prose about it ("no dedicated reading for networking"), which drifted from
 * the step links. Now the step links are the reading list: each renders
 * under its step with a collapsed "Details" (why listed, summary, license
 * line), the page's separate list keeps only the curated listings no node
 * links, and the "How the reading list follows the steps" and "Gaps and
 * limits" paragraphs are generated from these facts.
 */
export type ReadingResource = {
  resourceType: string;
  slug: string | null;
  attribution?: unknown;
  license?: string | null;
  /** The page's "why listed" for a curated listing, when it has one. */
  reason?: string;
};

export type ReadingNode = {
  id: string;
  title: string;
  resources: readonly ReadingResource[];
  children: readonly ReadingNode[];
};

export type RoadmapReadingFacts = {
  steps: number;
  stepsWithReading: number;
  /** Steps with no linked reading, in page order. */
  stepsWithout: { id: string; title: string }[];
  /** Every linked resource on the roadmap (root, sections and steps). */
  links: number;
  /** Listing slugs any node links. */
  listingSlugs: Set<string>;
  /** Attribution parties of the linked resources, most links first. */
  sources: { party: string; count: number }[];
};

function allNodes(node: ReadingNode): ReadingNode[] {
  return [node, ...node.children.flatMap(allNodes)];
}

function party(attribution: unknown): string | null {
  if (!attribution || typeof attribution !== "object") return null;
  const value = (attribution as { party?: unknown }).party;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function roadmapReadingFacts(root: ReadingNode): RoadmapReadingFacts {
  const steps = roadmapSteps(root);
  const stepsWithout = steps
    .filter((step) => step.resources.length === 0)
    .map(({ id, title }) => ({ id, title }));
  const resources = allNodes(root).flatMap((node) => node.resources);
  const listingSlugs = new Set(
    resources
      .filter((resource) => resource.resourceType === "listing")
      .flatMap((resource) => (resource.slug ? [resource.slug] : [])),
  );
  const counts = new Map<string, number>();
  for (const resource of resources) {
    const name = party(resource.attribution);
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const sources = [...counts]
    .map(([name, count]) => ({ party: name, count }))
    .sort((a, b) => b.count - a.count || a.party.localeCompare(b.party, "en"));
  return {
    steps: steps.length,
    stepsWithReading: steps.length - stepsWithout.length,
    stepsWithout,
    links: resources.length,
    listingSlugs,
    sources,
  };
}

/** A copy of the tree with the page's "why listed" on each linked listing. */
export function withResourceReasons<T extends ReadingNode>(
  root: T,
  reasons: Record<string, string>,
): T {
  return {
    ...root,
    resources: root.resources.map((resource) =>
      resource.resourceType === "listing" &&
      resource.slug &&
      reasons[resource.slug]
        ? { ...resource, reason: reasons[resource.slug] }
        : resource,
    ),
    children: root.children.map((child) =>
      withResourceReasons(child as T, reasons),
    ),
  };
}

/**
 * Prompt 65: the license notices a roadmap's linked listings need. A step's
 * resource prints only a short license line, so the page's "License texts"
 * section must also carry the notices of the listings its steps link, not
 * only those of its separate curated list. Without this a role page whose
 * steps link every curated listing printed no MIT notice at all.
 */
export function roadmapListingNoticeSources(root: ReadingNode) {
  return allNodes(root)
    .flatMap((node) => node.resources)
    .filter((resource) => resource.resourceType === "listing")
    .map((resource) => {
      const attribution = (resource.attribution ?? {}) as {
        notice?: unknown;
        party?: unknown;
      };
      return {
        notice:
          typeof attribution.notice === "string" ? attribution.notice : null,
        license: resource.license ?? null,
        party: party(resource.attribution),
      };
    });
}
