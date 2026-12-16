import "server-only";

import { createHash } from "node:crypto";
import {
  canonicalEditorialJson,
  currentEditorial,
} from "@/lib/prepkit/listing-editorial";
import { db } from "@/server/db/client";
import prepared from "../../../data/prepkit-seed/catalog-value-layer.json";
import definitions from "../../../data/prepkit-seed/roadmap-definitions.json";
import {
  EditorialError,
  companyBySlug,
  questionBySlug,
} from "./company-questions";
import { readDirectoryPage } from "./directory-pages";
import { listingBySlug } from "./listing-search";
import { ListingError } from "./listings";
import {
  type PublicRoadmapNode,
  RoadmapError,
  roadmapBySlug,
} from "./roadmaps";

const artifact = prepared as unknown as {
  entityEvidence: Record<
    string,
    {
      contentHash?: string;
      sourceCommit?: string;
      licenseHash?: string;
      sourceUrl?: string;
      definitionHash?: string;
      stage?: {
        name: string;
        format: string;
        notes: string;
        sourceUrl: string;
      };
      sourceEvidence?: {
        sourceId: string;
        sourceCommit: string;
        licenseId: string;
        licenseSha256: string;
        contentHash: string;
      } | null;
    }
  >;
  links: Array<{ from: string; to: string; rule: string; basis: string }>;
  bestResources: Array<{
    pageId: string;
    audiences: Array<{
      level: string;
      ordered: Array<{
        slug: string;
        editorialHash: string;
        linkCheckedAt: string;
        accessModel: string;
      }>;
    }>;
  }>;
};
const hash = (value: unknown) =>
  createHash("sha256").update(canonicalEditorialJson(value)).digest("hex");
export type StudyLink = {
  path: string;
  title: string;
  rule: string;
  basis: string;
};

/** Only approved endpoints whose current evidence still matches the reviewed
 * artifact can appear. The artifact grants no publication authority. */
async function endpoint(
  identity: string,
): Promise<{ path: string; title: string } | null> {
  const evidence = artifact.entityEvidence[identity];
  if (!evidence) return null;
  const colon = identity.indexOf(":");
  const kind = identity.slice(0, colon);
  const slug = identity.slice(colon + 1);
  try {
    if (kind === "listing" || kind === "question") {
      const row =
        kind === "listing"
          ? await listingBySlug(db, slug)
          : await questionBySlug(db, slug);
      if (
        row.attribution.contentHash !== evidence.contentHash ||
        row.sourceCommit !== evidence.sourceCommit ||
        row.attribution.licenseSnapshotHash !== evidence.licenseHash
      )
        return null;
      return {
        path: `/${kind === "listing" ? "listings" : "questions"}/${slug}`,
        title: row.title,
      };
    }
    if (kind === "company") {
      const row = await companyBySlug(db, slug);
      if (
        !row.policyEvidence.some(
          (e) =>
            e.contentHash === evidence.contentHash &&
            e.sourceUrl === evidence.sourceUrl,
        )
      )
        return null;
      const stage = evidence.stage;
      if (
        !stage ||
        !row.interviewProcess.some(
          (r) =>
            r.name === stage.name &&
            r.format === stage.format &&
            r.notes === stage.notes &&
            r.sourceUrl === stage.sourceUrl,
        )
      )
        return null;
      // Company URLs exist only when the directory content guard passes.
      if (!(await readDirectoryPage("company", slug))) return null;
      return { path: `/companies/${slug}`, title: row.name };
    }
    if (kind === "node" || kind === "roadmap") {
      const [roadmapSlug, key] = slug.split("/");
      const definition = definitions.roadmaps.find(
        (r) => r.slug === roadmapSlug,
      );
      if (!definition) return null;
      const row = await roadmapBySlug(db, roadmapSlug as string);
      if (row.origin !== definition.origin) return null;
      if (definition.origin === "derived") {
        const source = evidence.sourceEvidence;
        if (
          !source ||
          row.sourceRepo !== source.sourceId ||
          row.sourceCommit !== source.sourceCommit ||
          row.license !== source.licenseId ||
          row.attribution.licenseSnapshotHash !== source.licenseSha256 ||
          row.attribution.contentHash !== source.contentHash
        )
          return null;
      } else if (
        row.sourceRepo !== null ||
        row.sourceCommit !== null ||
        row.license !== null
      )
        return null;
      const matched = new Map<string, PublicRoadmapNode>();
      const match = (
        parentKey: string | null,
        nodes: PublicRoadmapNode[],
      ): boolean => {
        const expected = definition.nodes.filter(
          (d) => d.parentKey === parentKey,
        );
        return (
          expected.length === nodes.length &&
          expected.every((d) => {
            const n = nodes.find(
              (n) => n.position === d.position && n.title === d.title,
            );
            if (
              !n ||
              n.directAnswer !== d.directAnswer ||
              n.learningOutcome !== (d.learningOutcome ?? null)
            )
              return false;
            matched.set(d.key, n);
            return match(d.key, n.children);
          })
        );
      };
      // A changed learning outcome or tree cannot inherit a former study link.
      if (!match(null, [row.root])) return null;
      if (kind === "roadmap") {
        if (hash(definition) !== evidence.definitionHash) return null;
        return { path: `/roadmaps/${roadmapSlug}`, title: row.title };
      }
      const node = definition.nodes.find((n) => n.key === key);
      if (!node || hash(node) !== evidence.definitionHash) return null;
      if (
        node.targets.some(
          (target) =>
            !matched
              .get(node.key)
              ?.resources.some(
                (resource) =>
                  resource.resourceType === target.kind &&
                  resource.slug === target.slug,
              ),
        )
      )
        return null;
      return { path: `/roadmaps/${roadmapSlug}`, title: node.title };
    }
  } catch (error) {
    if (
      (error instanceof ListingError ||
        error instanceof EditorialError ||
        error instanceof RoadmapError) &&
      error.code === "NOT_FOUND"
    )
      return null;
    throw error;
  }
  return null;
}

export async function readStudyLinks(identity: string): Promise<StudyLink[]> {
  if (!(await endpoint(identity))) return [];
  const seen = new Set<string>();
  const byKind = new Map<string, number>();
  const selected = artifact.links.filter((edge) => {
    if (edge.from !== identity || seen.has(edge.to)) return false;
    const kind = edge.to.split(":")[0] as string;
    if ((byKind.get(kind) ?? 0) >= 3) return false;
    byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    seen.add(edge.to);
    return true;
  });
  const links = await Promise.all(
    selected.map(async (edge) => {
      if (edge.rule === "shared-reviewed-node" && !(await endpoint(edge.basis)))
        return null;
      const target = await endpoint(edge.to);
      return target ? { ...target, rule: edge.rule, basis: edge.basis } : null;
    }),
  );
  return links.filter((link): link is StudyLink => link !== null);
}

export async function readStudyOrdering(pageId: string) {
  const page = artifact.bestResources.find((p) => p.pageId === pageId);
  if (!page) return [];
  const currentPage = await readDirectoryPage(
    "best",
    pageId.replace(/^best-/, ""),
  );
  if (!currentPage) return [];
  const selected = new Set(currentPage.listings.map((r) => r.slug));
  return Promise.all(
    page.audiences.map(async (audience) => {
      const ordered = [];
      for (const candidate of audience.ordered.slice(0, 12)) {
        if (!selected.has(candidate.slug)) continue;
        const stamp = Date.parse(candidate.linkCheckedAt);
        if (stamp > Date.now() || Date.now() - stamp > 30 * 86400000) continue;
        const target = await endpoint(`listing:${candidate.slug}`);
        if (!target) continue;
        const listing = await listingBySlug(db, candidate.slug);
        if (listing.priceModel !== candidate.accessModel) continue;
        const editorial = currentEditorial(
          listing.editorial,
          listing.attribution,
        );
        if (
          !editorial ||
          hash(editorial) !== candidate.editorialHash ||
          Date.now() - Date.parse(editorial.reviewedAt) > 30 * 86400000 ||
          Date.parse(editorial.reviewedAt) > Date.now()
        )
          continue;
        ordered.push(target);
      }
      return { level: audience.level, ordered };
    }),
  );
}
