import { readFile } from "node:fs/promises";
import { z } from "zod";
import { INGESTION_SOURCES, sha256Hex } from "../../src/lib/prepkit/ingestion";
import {
  EDITORIAL_LEVELS,
  METADATA_ONLY_EDITORIAL_SOURCES,
  canonicalEditorialJson,
} from "../../src/lib/prepkit/listing-editorial";
import { validateRoadmapSeed } from "../../src/lib/prepkit/roadmap-seed";
import { catalogReview } from "./catalog-review";
import { editorialFile, verifyEditorialEvidence } from "./editorial";
import { approvedRecord } from "./import";
import { pageFacets, recordMatchesFacets } from "./page-candidates";
import {
  buildQuestionReferences,
  readQuestionReferenceInputs,
} from "./question-references";
import { readRepositoryCatalog } from "./repository-catalog";
import { type DerivedEvidence, verifyDerivedProvenance } from "./roadmaps";
import { digest } from "./seed-evidence";

export const VALUE_LAYER_FILE = "data/prepkit-seed/catalog-value-layer.json";
const FILES = {
  approved: "data/prepkit-seed/approved.json",
  manifest: "data/prepkit-seed/repository-catalog.json",
  editorial: "data/prepkit-seed/listing-editorial.json",
  roadmaps: "data/prepkit-seed/roadmap-definitions.json",
  pages: "data/prepkit-seed/launch-pages.json",
  resolutions: "data/prepkit-seed/editorial-prose-resolutions.json",
  companySelections: "data/prepkit-seed/company-study-selections.json",
  companyRevisions: "data/prepkit-seed/company-policy-revisions.json",
} as const;

const pagesSchema = z.array(
  z
    .object({
      id: z.string().min(1),
      family: z.string(),
      facets: pageFacets.optional(),
    })
    .passthrough(),
);
type Questions = Awaited<ReturnType<typeof buildQuestionReferences>>;
export type ValueInputs = {
  approved: unknown;
  manifest: unknown;
  editorial: unknown;
  roadmaps: unknown;
  pages: unknown;
  questions: Questions;
  inputSha256: Record<string, string>;
  evaluatedAt: string;
  withdrawn?: string[];
  roadmapEvidence?: Record<string, DerivedEvidence>;
  companySelections?: {
    entries: Array<{
      companySlug: string;
      companyName: string;
      sourceUrl: string;
      contentHash: string;
      stage: unknown;
      listingSlug: string;
      roadmapSlug: string;
      basis: string;
    }>;
  };
  companyRevisions?: {
    rows: Array<{
      company: string;
      sourceUrl: string;
      contentHash: string;
      processStages: unknown[];
    }>;
  };
};

function indexed<T>(rows: T[], key: (row: T) => string, label: string) {
  const result = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    if (result.has(id)) throw new Error(`value-duplicate-${label}:${id}`);
    result.set(id, row);
  }
  return result;
}
const lexical = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Preparation artifact only. A consumer must recheck public visibility and
 * source hashes before rendering a link; this file never approves an entity.
 * Rules are explicit in the artifact so every association can be inspected.
 */
export function buildValueLayer(input: ValueInputs) {
  const now = Date.parse(z.string().datetime().parse(input.evaluatedAt));
  const approved = z.array(approvedRecord).parse(input.approved);
  const listings = indexed(
    approved.filter((r) => r.kind === "listing"),
    (r) => r.data.slug,
    "listing",
  );
  const manifest = indexed(
    catalogReview.parse(input.manifest).entries,
    (r) => `${r.sourceId}:${r.sourceKey}`,
    "manifest",
  );
  const reviews = indexed(
    editorialFile.parse(input.editorial).entries,
    (r) => `${r.sourceId}:${r.sourceKey}`,
    "editorial",
  );
  const pages = indexed(pagesSchema.parse(input.pages), (p) => p.id, "page");
  const roadmaps = validateRoadmapSeed(input.roadmaps).roadmaps;
  const questions = indexed(
    input.questions.questions.filter(
      (q) =>
        q.resolution === "approved-baseline" ||
        q.resolution === "approve-under-decision",
    ),
    (q) => q.slug,
    "question",
  );
  const entityEvidence: Record<string, unknown> = {};
  const listingReview = new Map<
    string,
    typeof reviews extends Map<string, infer V> ? V : never
  >();
  for (const [slug, record] of listings) {
    if (
      digest(JSON.stringify(record.evidence.sourceFacts)) !==
      record.evidence.contentHash
    )
      throw new Error(`value-evidence-integrity:${slug}`);
    const sourceKey = [...manifest.values()].find(
      (r) =>
        r.kind === "listing" &&
        r.sourceId === record.data.sourceRepo &&
        r.url === record.data.url,
    );
    if (
      !sourceKey ||
      sourceKey.review.status !== "approved" ||
      sourceKey.contentHash !== record.data.attribution.contentHash ||
      !record.data.sourceCommit ||
      !record.data.attribution.licenseSnapshotHash
    )
      throw new Error(`value-listing-binding:${slug}`);
    const identity = `${sourceKey.sourceId}:${sourceKey.sourceKey}`;
    const review = reviews.get(identity);
    if (
      review &&
      !METADATA_ONLY_EDITORIAL_SOURCES.has(record.data.sourceRepo ?? "") &&
      !input.withdrawn?.includes(identity)
    ) {
      if (
        review.contentHash !== sourceKey.contentHash ||
        review.editorial.sourceContentHash !== sourceKey.contentHash
      )
        throw new Error(`value-editorial-binding:${slug}`);
      listingReview.set(slug, review);
    }
    entityEvidence[`listing:${slug}`] = {
      identity,
      contentHash: sourceKey.contentHash,
      sourceCommit: record.data.sourceCommit,
      licenseHash: record.data.attribution.licenseSnapshotHash,
    };
  }
  for (const [slug, q] of questions) {
    const owner = manifest.get(`${q.owner.sourceId}:${q.owner.sourceKey}`);
    if (!owner || owner.contentHash !== q.owner.contentHash)
      throw new Error(`value-question-binding:${slug}`);
    const sourceId = q.owner.sourceId;
    if (
      sourceId !== "tech-interview-handbook" &&
      sourceId !== "neetcode-150-blind-75"
    )
      throw new Error(`value-question-source:${slug}`);
    const definition = INGESTION_SOURCES[sourceId];
    entityEvidence[`question:${slug}`] = {
      ...q.owner,
      sourceCommit: definition.pinnedCommit,
      licenseHash: definition.licenseSha256,
    };
  }
  const edges = new Map<
    string,
    { from: string; to: string; rule: string; basis: string }
  >();
  const gaps: Array<{ entity: string; reason: string }> = [];
  const add = (from: string, to: string, rule: string, basis: string) => {
    if (from === to) return;
    const key = `${from}|${to}|${rule}|${basis}`;
    edges.set(key, { from, to, rule, basis });
  };
  for (const roadmap of roadmaps) {
    for (const node of roadmap.nodes) {
      const id = `node:${roadmap.slug}/${node.key}`;
      entityEvidence[id] = {
        roadmapSlug: roadmap.slug,
        nodeKey: node.key,
        definitionHash: sha256Hex(canonicalEditorialJson(node)),
        provenance: roadmap.provenance ?? null,
        sourceEvidence: input.roadmapEvidence?.[roadmap.slug] ?? null,
      };
      const selectedListings: string[] = [];
      for (const target of node.targets) {
        if (
          target.kind === "listing"
            ? !listings.has(target.slug)
            : !questions.has(target.slug)
        ) {
          gaps.push({
            entity: id,
            reason: `Unapproved or absent ${target.kind}:${target.slug}; no link prepared.`,
          });
          continue;
        }
        const from = `${target.kind}:${target.slug}`;
        add(from, id, "explicit-node-target", id);
        if (target.kind === "listing") selectedListings.push(from);
      }
      for (const from of selectedListings)
        for (const to of selectedListings)
          add(from, to, "shared-reviewed-node", id);
    }
  }
  for (const [slug, question] of questions) {
    for (const listing of question.relatedListings) {
      if (!listings.has(listing.slug))
        throw new Error(`value-question-listing-missing:${listing.slug}`);
      add(
        `question:${slug}`,
        `listing:${listing.slug}`,
        "reviewed-question-resource",
        listing.basis,
      );
      add(
        `listing:${listing.slug}`,
        `question:${slug}`,
        "reviewed-question-resource",
        listing.basis,
      );
    }
  }
  for (const selection of input.companySelections?.entries ?? []) {
    const source = input.companyRevisions?.rows.find(
      (r) =>
        r.company === selection.companyName &&
        r.contentHash === selection.contentHash &&
        r.sourceUrl === selection.sourceUrl,
    );
    const roadmap = roadmaps.find((r) => r.slug === selection.roadmapSlug);
    if (
      !source ||
      !source.processStages.some(
        (s) =>
          canonicalEditorialJson(s) === canonicalEditorialJson(selection.stage),
      ) ||
      !roadmap ||
      !listings.has(selection.listingSlug)
    )
      throw new Error("value-company-binding");
    const company = `company:${selection.companySlug}`;
    const target = `roadmap:${roadmap.slug}`;
    entityEvidence[company] = {
      contentHash: selection.contentHash,
      sourceUrl: selection.sourceUrl,
      stage: selection.stage,
    };
    entityEvidence[target] = {
      definitionHash: sha256Hex(canonicalEditorialJson(roadmap)),
      sourceEvidence: input.roadmapEvidence?.[roadmap.slug] ?? null,
    };
    add(company, target, "reviewed-company-study", selection.basis);
    add(
      company,
      `listing:${selection.listingSlug}`,
      "reviewed-company-study",
      selection.basis,
    );
    add(
      `listing:${selection.listingSlug}`,
      company,
      "reviewed-company-study",
      selection.basis,
    );
  }

  // Coverage is page membership, not a word count or a quality score. Known
  // audience comes only from reviewed editorial; difficulty is never a proxy.
  const bestResources = [...pages.values()]
    .filter((p) => p.family === "best")
    .sort((a, b) => lexical(a.id, b.id))
    .map((page) => {
      const eligible = [...listings.values()].filter(
        (r) =>
          r.evidence.launchPages.includes(page.id) ||
          recordMatchesFacets(r, page.facets),
      );
      const excluded: Array<{ slug: string; reason: string }> = [];
      const reviewed = eligible.filter((r) => {
        const review = listingReview.get(r.data.slug);
        const dates = [r.evidence.linkCheckedAt, review?.editorial.reviewedAt];
        const fresh = dates.every(
          (stamp) =>
            stamp &&
            Date.parse(stamp) <= now &&
            now - Date.parse(stamp) <= 30 * 86400000,
        );
        if (
          !review ||
          !review.editorial.levels.length ||
          !fresh ||
          r.evidence.linkStatus !== "healthy"
        ) {
          excluded.push({
            slug: r.data.slug,
            reason: !review
              ? "No current reviewed editorial."
              : !review.editorial.levels.length
                ? "Audience has not been reviewed."
                : "Editorial or destination verification is stale, future-dated, or unhealthy.",
          });
          return false;
        }
        return true;
      });
      return {
        pageId: page.id,
        audiences: EDITORIAL_LEVELS.map((level) => {
          const selected = reviewed.filter((r) =>
            listingReview.get(r.data.slug)?.editorial.levels.includes(level),
          );
          const ordered = selected
            .map((r) => ({
              slug: r.data.slug,
              coverageBasis: r.evidence.launchPages.includes(page.id)
                ? "explicit-page-selection"
                : "reviewed-facet-match",
              accessModel: r.data.priceModel,
              linkCheckedAt: r.evidence.linkCheckedAt,
              editorialHash: sha256Hex(
                canonicalEditorialJson(
                  listingReview.get(r.data.slug)?.editorial,
                ),
              ),
            }))
            .sort(
              (a, b) =>
                Number(b.coverageBasis === "explicit-page-selection") -
                  Number(a.coverageBasis === "explicit-page-selection") ||
                Number(b.accessModel === "free") -
                  Number(a.accessModel === "free") ||
                Date.parse(b.linkCheckedAt) - Date.parse(a.linkCheckedAt) ||
                lexical(a.slug, b.slug),
            );
          return { level, startHere: ordered[0]?.slug ?? null, ordered };
        }),
        excluded: excluded.sort((a, b) => lexical(a.slug, b.slug)),
      };
    });
  return {
    version: 1,
    evaluatedAt: input.evaluatedAt,
    productionMutated: false,
    publicationStatus: "prepared-only",
    inputSha256: input.inputSha256,
    questionInputSha256: input.questions.inputs,
    rules: {
      "reviewed-company-study":
        "Explicit PrepKit study selection bound to a dated process stage. This does not establish employer endorsement, required methods or actual interview questions.",
      "explicit-node-target":
        "The reviewed roadmap node explicitly selects the resource or question. The destination must also be approved at render time.",
      "shared-reviewed-node":
        "Both resources were selected for the same reviewed learning outcome. This means complementary study material, not equivalent coverage or employer endorsement.",
      "reviewed-question-resource":
        "Use the explicit topic-resource review and node selections rebuilt by the question-reference pipeline. Reverse links preserve the same basis.",
      "start-here":
        "Within a reviewed audience, prefer an explicit page selection over a facet match, then evidenced free access, then more recently checked destinations. Slug breaks ties reproducibly. Both editorial and link checks must be within 30 days. This is PrepKit study ordering, not a quality or popularity ranking. Other access models are not ranked against each other. A link check does not establish content freshness.",
    },
    entityEvidence,
    links: [...edges.values()].sort((a, b) =>
      lexical(canonicalEditorialJson(a), canonicalEditorialJson(b)),
    ),
    bestResources,
    gaps: [
      ...gaps,
      ...(input.companySelections?.entries.length
        ? []
        : [
            {
              entity: "companies",
              reason:
                "No reviewed company-to-resource or company-to-roadmap selections in these inputs. Employer relationships must not be inferred from publisher names or general topic overlap.",
            },
          ]),
    ],
  };
}

export async function prepareValueLayer(evaluatedAt: string) {
  const raw: Record<string, unknown> = {};
  const inputSha256: Record<string, string> = {};
  for (const [key, path] of Object.entries(FILES)) {
    const bytes = await readFile(path);
    raw[key] = JSON.parse(bytes.toString("utf8"));
    inputSha256[path] = sha256Hex(bytes);
  }
  // Rebuild from pinned source bytes, not a possibly stale generated report.
  const editorial = await verifyEditorialEvidence(
    editorialFile.parse(raw.editorial),
    "data/prepkit-seed/repository-recordings",
  );
  // Recheck licenses and path-scoped acquisition evidence as catalog import
  // does. Hashing an unchecked edited manifest would not establish its rights.
  const catalog = await readRepositoryCatalog(
    "data/prepkit-seed/repository-recordings",
    editorial,
  );
  const identities = indexed(
    catalog.entries,
    (r) => `${r.sourceId}:${r.sourceKey}`,
    "recorded-source",
  );
  for (const row of catalogReview.parse(raw.manifest).entries) {
    if (
      row.kind === "listing" &&
      row.review.status === "approved" &&
      identities.get(`${row.sourceId}:${row.sourceKey}`)?.contentHash !==
        row.contentHash
    )
      throw new Error("value-recorded-source-mismatch");
  }
  const questions = await buildQuestionReferences(
    await readQuestionReferenceInputs(),
  );
  const roadmapEvidence: Record<string, DerivedEvidence> = {};
  for (const roadmap of validateRoadmapSeed(raw.roadmaps).roadmaps) {
    if (roadmap.origin === "derived")
      roadmapEvidence[roadmap.slug] = await verifyDerivedProvenance(
        roadmap,
        "data/prepkit-seed/repository-recordings",
      );
  }
  const decisions = z
    .object({
      entries: z.array(
        z.object({
          identity: z.string(),
          editorialSha256: z.string(),
          // A repeated caveat (OD-3X-03) keeps the note counted; only a
          // withdrawal removes it from study ordering.
          resolution: z.enum(["withdrawn", "repeated-caveat"]),
        }),
      ),
    })
    .parse(raw.resolutions);
  for (const decision of decisions.entries) {
    const entry = editorial.entries.find(
      (r) => `${r.sourceId}:${r.sourceKey}` === decision.identity,
    );
    if (
      !entry ||
      sha256Hex(canonicalEditorialJson(entry.editorial)) !==
        decision.editorialSha256
    )
      throw new Error("value-withdrawal-binding");
  }
  return buildValueLayer({
    ...raw,
    questions,
    inputSha256,
    evaluatedAt,
    withdrawn: decisions.entries
      .filter((r) => r.resolution === "withdrawn")
      .map((r) => r.identity),
    roadmapEvidence,
  } as ValueInputs);
}
