import "server-only";

import { cache } from "react";

import { directoryPath } from "@/lib/prepkit/directory-pages";
import { roadmapPath } from "@/lib/prepkit/directory-search";
import { isPermanentlyLinkOnly } from "@/lib/prepkit/ingestion";
import { roadmapStepCount } from "@/lib/prepkit/roadmap-steps";
import { ROADMAP_INDEX_LIMIT } from "@/lib/prepkit/roadmaps";
import { db } from "@/server/db/client";

import { directoryIndex, readRoadmapFallback } from "./directory-pages";
import { type PublicRoadmapNode, roadmapIndex } from "./roadmaps";

/**
 * Read models for the public roadmap index and the roadmap fallback on the
 * role detail route (prompt 61 P1.4).
 *
 * URL contract: a roadmap that a qualified role directory page embeds
 * (`editorial.roadmapSlug`) is reached through that page. Any other
 * approved roadmap is reached at `/roadmaps/<roadmap slug>`, which the role
 * route serves from the roadmap aggregate. Role pages and roadmaps share
 * the `/roadmaps/` namespace; a role page whose slug equals a different
 * roadmap's slug owns the URL, and that roadmap is left out of the index
 * rather than linked to the wrong page.
 *
 * Thin-page policy, mirroring the role family: a fallback roadmap page is
 * indexable only with at least 8 nodes and 5 linked approved resources.
 * Otherwise it renders for visitors and members as `noindex, follow`.
 */
export const ROADMAP_FALLBACK_MIN_NODES = 8;
export const ROADMAP_FALLBACK_MIN_RESOURCES = 5;

export function qualifiesRoadmapFallback(
  nodeCount: number,
  resourceCount: number,
): boolean {
  return (
    nodeCount >= ROADMAP_FALLBACK_MIN_NODES &&
    resourceCount >= ROADMAP_FALLBACK_MIN_RESOURCES
  );
}

function countNodes(node: PublicRoadmapNode): {
  nodes: number;
  resources: number;
} {
  return node.children.reduce(
    (sum, child) => {
      const value = countNodes(child);
      return {
        nodes: sum.nodes + value.nodes,
        resources: sum.resources + value.resources,
      };
    },
    { nodes: 1, resources: node.resources.length },
  );
}

type IndexRow = Awaited<ReturnType<typeof roadmapIndex>>[number];
export type RoadmapIndexItem = Omit<
  IndexRow,
  "lastSynced" | "updatedAt" | "origin"
> & {
  origin: "original" | "derived";
  lastSynced: string | null;
  updatedAt: string;
  /** Locale-less public path. */
  href: string;
  linkKind: "directory" | "roadmap";
  indexable: boolean;
};

/** Every approved roadmap that has a public URL, in title order. */
export const readRoadmapIndex = cache(
  async (): Promise<{ items: RoadmapIndexItem[] }> => {
    const [rows, pages] = await Promise.all([
      roadmapIndex(db, { limit: ROADMAP_INDEX_LIMIT }),
      directoryIndex(),
    ]);
    const roles = pages.filter((page) => page.family === "role");
    const roleSlugs = new Set(roles.map((page) => page.slug));
    const embeddedBy = new Map<string, string>();
    for (const page of roles)
      if (page.roadmap && !embeddedBy.has(page.roadmap.id))
        embeddedBy.set(page.roadmap.id, page.slug);
    const items: RoadmapIndexItem[] = [];
    for (const row of rows) {
      if (isPermanentlyLinkOnly({ sourceId: row.sourceRepo })) continue;
      const roleSlug = embeddedBy.get(row.id);
      if (!roleSlug && roleSlugs.has(row.slug)) continue;
      items.push({
        ...row,
        origin: row.origin === "derived" ? "derived" : "original",
        lastSynced: row.lastSynced?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
        href: roleSlug
          ? directoryPath("role", roleSlug)
          : roadmapPath(row.slug),
        linkKind: roleSlug ? "directory" : "roadmap",
        indexable: roleSlug
          ? true
          : qualifiesRoadmapFallback(row.nodeCount, row.resourceCount),
      });
    }
    return { items };
  },
);

export type RoadmapPageRead =
  | { kind: "redirect"; path: string }
  | {
      kind: "page";
      roadmap: NonNullable<Awaited<ReturnType<typeof readRoadmapFallback>>>;
      nodeCount: number;
      /** Trackable steps (prompt 64 P0-3): what the page shows and counts. */
      stepCount: number;
      resourceCount: number;
      indexable: boolean;
    };

/**
 * The roadmap fallback for `/roadmaps/<slug>` when no qualified role page
 * has that slug. A roadmap that a role page embeds redirects there, so one
 * roadmap never has two indexable URLs.
 */
export const readRoadmapPage = cache(
  async (slug: string): Promise<RoadmapPageRead | null> => {
    const roadmap = await readRoadmapFallback(slug);
    if (!roadmap) return null;
    const embedding = (await directoryIndex()).find(
      (page) => page.family === "role" && page.roadmap?.id === roadmap.id,
    );
    if (embedding)
      return { kind: "redirect", path: directoryPath("role", embedding.slug) };
    const counts = countNodes(roadmap.root);
    return {
      kind: "page",
      roadmap,
      nodeCount: counts.nodes,
      stepCount: roadmapStepCount(roadmap.root),
      resourceCount: counts.resources,
      indexable: qualifiesRoadmapFallback(counts.nodes, counts.resources),
    };
  },
);
