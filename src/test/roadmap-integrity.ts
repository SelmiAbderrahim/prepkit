// Every roadmap PrepKit publishes, as public node trees, for data and
// rendering tests (prompt 64 P0-3, P1-3, P2-1, P2-2). PrepKit-written and
// Grind 75 roadmaps come from `data/prepkit-seed/roadmap-definitions.json`;
// Coding Interview University and the two DataBurst maps come from the
// pinned repository recordings through the same parser ingestion uses.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  INGESTION_SOURCES,
  type IngestionSourceId,
} from "@/lib/prepkit/ingestion";
import { parseSource } from "@/lib/prepkit/ingestion-parsers";
import type { RoadmapSeedFile } from "@/lib/prepkit/roadmap-seed";
import type { PublicRoadmapNode } from "@/server/prepkit/roadmaps";

export type RoadmapFixture = {
  slug: string;
  title: string;
  origin: "original" | "derived";
  roleId: string | null;
  topicId: string | null;
  root: PublicRoadmapNode;
};

const RECORDINGS = "data/prepkit-seed/repository-recordings";

function publicNode(
  value: { id: string; title: string; directAnswer: string },
  position: number,
  children: PublicRoadmapNode[],
): PublicRoadmapNode {
  return {
    id: value.id,
    title: value.title,
    position,
    directAnswer: value.directAnswer,
    learningOutcome: null,
    learningOutcomeLocales: null,
    effortHours: null,
    resources: [],
    children,
  };
}

export function definitionRoadmaps(
  file = "data/prepkit-seed/roadmap-definitions.json",
): RoadmapFixture[] {
  const seed = JSON.parse(readFileSync(file, "utf8")) as RoadmapSeedFile;
  return seed.roadmaps.map((definition) => {
    const byParent = new Map<string | null, typeof definition.nodes>();
    for (const node of definition.nodes) {
      const list = byParent.get(node.parentKey) ?? [];
      list.push(node);
      byParent.set(node.parentKey, list);
    }
    // Same order as the public read: position, then title.
    const build = (
      node: (typeof definition.nodes)[number],
    ): PublicRoadmapNode =>
      publicNode(
        { id: node.key, title: node.title, directAnswer: node.directAnswer },
        node.position,
        [...(byParent.get(node.key) ?? [])]
          .sort(
            (a, b) => a.position - b.position || a.title.localeCompare(b.title),
          )
          .map(build),
      );
    const roots = byParent.get(null) ?? [];
    if (roots.length !== 1)
      throw new Error(`${definition.slug}: expected one root`);
    return {
      slug: definition.slug,
      title: definition.title,
      origin: definition.origin,
      roleId: definition.roleId ?? null,
      topicId: definition.topicId ?? null,
      root: build(roots[0] as (typeof definition.nodes)[number]),
    };
  });
}

function recordedFiles(sourceId: IngestionSourceId) {
  const base = join(RECORDINGS, sourceId);
  const [commit] = readdirSync(base);
  if (!commit) throw new Error(`${sourceId}: no recording`);
  const files = new Map<string, string>();
  for (const path of INGESTION_SOURCES[sourceId].fetchPaths)
    files.set(path, readFileSync(join(base, commit, "files", path), "utf8"));
  return { commit, files, metadataPaths: [] as string[] };
}

export function derivedRoadmaps(): RoadmapFixture[] {
  const out: RoadmapFixture[] = [];
  for (const sourceId of [
    "coding-interview-university",
    "data-engineering-roadmap",
  ] as const) {
    for (const record of parseSource(sourceId, recordedFiles(sourceId))
      .records) {
      if (record.kind !== "roadmap") continue;
      type Ingested = (typeof record)["root"];
      const build = (node: Ingested, position: number): PublicRoadmapNode =>
        publicNode(
          { id: node.key, title: node.title, directAnswer: node.directAnswer },
          position,
          node.children.map((child, index) => build(child, index)),
        );
      out.push({
        slug: record.sourcePath,
        title: record.title,
        origin: "derived",
        roleId: record.roleId ?? null,
        topicId: record.topicId ?? null,
        root: build(record.root, 0),
      });
    }
  }
  return out;
}

export const allRoadmaps = () => [
  ...definitionRoadmaps(),
  ...derivedRoadmaps(),
];
