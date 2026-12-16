import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { DIRECTORY_GUARD } from "../../src/lib/prepkit/directory-pages";
import {
  INGESTION_SOURCES,
  type IngestQuestion,
  hashRecord,
  isPermanentlyLinkOnly,
  sha256Hex,
} from "../../src/lib/prepkit/ingestion";
import { parseSource } from "../../src/lib/prepkit/ingestion-parsers";
import {
  PROGRAMMING_LANGUAGE_IDS,
  TOPIC_IDS,
} from "../../src/lib/prepkit/registries";
import { validateRoadmapSeed } from "../../src/lib/prepkit/roadmap-seed";
import { acquireSource } from "../../src/server/prepkit/ingestion";
import { createRecordedFetcher } from "../../src/server/prepkit/ingestion-fetch";
import { catalogReview } from "./catalog-review";
import { type LinkResult, checkRepositoryLink } from "./link-health";
import { questionApprovalFile } from "./question-approvals";

/**
 * 3x prompt 06: the reviewed question-reference plan.
 *
 * Builds one deterministic file from pinned inputs: the catalog review
 * manifest, the restored-production baseline inventory, the owner approval
 * decisions, the reviewed roadmap definitions, a guarded link recheck, a
 * reviewed relation map and the OD-3X-03 question path amendment. Every input is bound by SHA-256, so a changed
 * input makes the plan stale and every consumer fails closed.
 *
 * Only the two cleared question sources contribute, and only their allowed
 * fields (title, topic/pattern, difficulty, list membership, outbound URL).
 * The plan never contains a problem statement, solution or NeetCode order,
 * and it never attaches a language or company without evidence.
 */
export const QUESTION_REFERENCES_FILE =
  "data/prepkit-seed/question-references.json";
export const QUESTION_LINK_RECHECK_FILE =
  "data/prepkit-seed/question-link-recheck.json";
export const QUESTION_RELATIONS_REVIEW_FILE =
  "data/prepkit-seed/question-relations-review.json";
export const QUESTION_PATH_AMENDMENTS_FILE =
  "data/prepkit-seed/question-path-amendments.json";
/** OD-3X-03 item 4: a link status older than this does not verify a record. */
export const QUESTION_LINK_FRESHNESS_DAYS = 30;
export const QUESTION_BASELINE_INVENTORY_FILE =
  "data/prepkit-seed/question-baseline-inventory.json";

/** The ledger clears question metadata from exactly these repositories. */
export const QUESTION_SOURCE_IDS = [
  "tech-interview-handbook",
  "neetcode-150-blind-75",
] as const;
type QuestionSourceId = (typeof QUESTION_SOURCE_IDS)[number];

const LEETCODE = /^https:\/\/leetcode\.com\/problems\/([a-z0-9-]+)\/$/;
const hash = z.string().regex(/^[a-f0-9]{64}$/);

export class QuestionReferenceError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const linkStatus = z.enum(["healthy", "moved", "broken", "unverified"]);
const linkAttempt = z
  .object({
    method: z.enum(["HEAD", "GET-discard-body"]),
    checkedAt: z.string().datetime(),
    status: linkStatus,
    httpStatus: z.number().int().nullable(),
  })
  .strict();
const linkRecord = z
  .object({
    url: z.string().url(),
    sourceId: z.enum(QUESTION_SOURCE_IDS),
    checkedAt: z.string().datetime(),
    status: linkStatus,
    httpStatus: z.number().int().nullable(),
    /** The attempt that produced `status`; every attempt is kept. */
    method: z.enum(["HEAD", "GET-discard-body"]),
    attempts: z.array(linkAttempt).min(1).max(2),
  })
  .strict();
export const questionLinkRecheck = z
  .object({
    version: z.literal(2),
    decision: z.literal("OD-3X-03"),
    method: z.literal("guarded-head-then-get-discard-body"),
    freshnessDays: z.literal(QUESTION_LINK_FRESHNESS_DAYS),
    checkedAt: z.string().datetime(),
    links: z.array(linkRecord).min(1),
  })
  .strict();

const amendmentFile = z
  .object({
    path: z
      .string()
      .regex(/^apps\/website\/contents\/algorithms\/[a-z-]+\.md$/),
    sha256: hash,
    gitBlobSha: z.string().regex(/^[a-f0-9]{40}$/),
  })
  .strict();
export const questionPathAmendments = z
  .object({
    version: z.literal(1),
    decision: z.literal("OD-3X-03"),
    reviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reviewer: z.string().min(3),
    sourceId: z.literal("tech-interview-handbook"),
    repository: z.literal("yangshun/tech-interview-handbook"),
    sourceCommit: z.string().regex(/^[a-f0-9]{40}$/),
    licenseId: z.literal("mit"),
    licensePath: z.literal("LICENSE"),
    licenseSha256: hash,
    sections: z.tuple([
      z.literal("Essential questions"),
      z.literal("Recommended practice questions"),
    ]),
    allowedFields: z.tuple([
      z.literal("title"),
      z.literal("externalUrl"),
      z.literal("topicId"),
      z.literal("listSection"),
    ]),
    excluded: z.string().min(40),
    publicationRule: z.string().min(40),
    files: z.array(amendmentFile.extend({ topicId: z.enum(TOPIC_IDS) })).min(1),
    rejectedFiles: z.array(
      amendmentFile.extend({ reason: z.string().min(20) }),
    ),
  })
  .strict();

const relationListing = z
  .object({ slug: z.string().min(1).max(200), basis: z.string().min(10) })
  .strict();
export const questionRelationsReview = z
  .object({
    version: z.literal(1),
    reviewedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reviewer: z.string().min(3),
    method: z.string().min(20),
    roadmapSlug: z.string().min(1),
    topicListings: z.record(z.enum(TOPIC_IDS), z.array(relationListing)),
    topicGaps: z.record(z.enum(TOPIC_IDS), z.string().min(10)),
    languageEvidence: z.string().min(20),
    nextLawfulSources: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z0-9-]+$/),
            description: z.string().min(20),
            requiredStep: z.string().min(20),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

const inventoryEntry = z
  .object({
    sourceId: z.string(),
    sourceKey: z.string(),
    kind: z.string(),
    group: z.string(),
    contentHash: hash,
  })
  .passthrough();
const baselineInventory = z
  .object({ entries: z.array(inventoryEntry), database: z.string() })
  .passthrough();

const approvedListing = z
  .object({
    kind: z.literal("listing"),
    data: z
      .object({ slug: z.string(), tags: z.array(z.string()) })
      .passthrough(),
  })
  .passthrough();

export type QuestionReferenceInputs = {
  manifest: unknown;
  amendments: unknown;
  baseline: unknown;
  approvals: unknown;
  roadmapDefinitions: unknown;
  linkRecheck: unknown;
  relations: unknown;
  approvedListings: unknown;
  plan: unknown;
  /** sha256 of each input file's exact bytes. */
  hashes: Record<string, string>;
  recordings: string;
};

/** Parses the cleared question sources from their hash-verified recordings. */
async function recordedQuestions(recordings: string) {
  const fetcher = createRecordedFetcher(recordings);
  const records = new Map<string, IngestQuestion>();
  for (const sourceId of QUESTION_SOURCE_IDS) {
    const source = INGESTION_SOURCES[sourceId];
    if (
      source.licenseId !== "mit" ||
      source.classification !== "EMBED_WITH_ATTRIBUTION" ||
      source.produces !== "question" ||
      isPermanentlyLinkOnly({ sourceId })
    )
      throw new QuestionReferenceError("question-source-not-cleared");
    const parsed = parseSource(sourceId, await acquireSource(source, fetcher));
    for (const record of parsed.records)
      if (record.kind === "question")
        records.set(`${sourceId}|${record.key}`, record);
  }
  return records;
}

/**
 * OD-3X-03 staged candidates from the amended TIH algorithm pages. Each file
 * and the license are checked against the pinned recording by SHA-256, and
 * only list items under the two approved headings are read: link text and
 * LeetCode URL. Candidates are staged, never imported or published here.
 */
async function amendmentCandidates(
  recordings: string,
  amendmentsRaw: unknown,
  known: Set<string>,
) {
  const amendments = questionPathAmendments.parse(amendmentsRaw);
  const source = INGESTION_SOURCES[amendments.sourceId];
  if (
    amendments.sourceCommit !== source.pinnedCommit ||
    source.licenseId !== amendments.licenseId ||
    isPermanentlyLinkOnly({ sourceId: source.id })
  )
    throw new QuestionReferenceError("question-amendment-pin");
  const root = path.join(recordings, source.id, source.pinnedCommit, "files");
  if (
    sha256Hex(await readFile(path.join(root, amendments.licensePath))) !==
    amendments.licenseSha256
  )
    throw new QuestionReferenceError("question-amendment-license");
  const candidates = new Map<
    string,
    {
      url: string;
      slug: string;
      title: string;
      topicId: string;
      sourcePath: string;
      listSection: string;
    }
  >();
  let alreadyCleared = 0;
  for (const file of amendments.files) {
    const bytes = await readFile(path.join(root, file.path));
    if (sha256Hex(bytes) !== file.sha256)
      throw new QuestionReferenceError("question-amendment-file");
    let section: string | null = null;
    for (const line of bytes.toString("utf8").split("\n")) {
      if (line.startsWith("## ")) {
        const heading = line.slice(3).trim();
        section = (amendments.sections as readonly string[]).includes(heading)
          ? heading
          : null;
        continue;
      }
      if (!section) continue;
      const match =
        /^- \[([^\]]{1,200})\]\((https:\/\/leetcode\.com\/problems\/([a-z0-9-]+))\/?\)\s*$/.exec(
          line,
        );
      if (!match) continue;
      const url = `${match[2]}/`;
      if (known.has(url)) {
        alreadyCleared++;
        continue;
      }
      if (candidates.has(url) || isPermanentlyLinkOnly({ url })) continue;
      candidates.set(url, {
        url,
        slug: match[3] as string,
        title: (match[1] as string).trim(),
        topicId: file.topicId,
        sourcePath: file.path,
        listSection: section,
      });
    }
  }
  return {
    amendments,
    alreadyCleared,
    candidates: [...candidates.values()].sort((a, b) =>
      a.url.localeCompare(b.url),
    ),
  };
}

/** Fixed, deterministic candidate URLs for the recheck command. */
export async function amendmentCandidateUrls(
  recordings: string,
  amendmentsRaw: unknown,
  manifestRaw: unknown,
) {
  const known = new Set(
    catalogReview
      .parse(manifestRaw)
      .entries.filter((e) => e.kind === "question")
      .map((e) => e.url),
  );
  return (
    await amendmentCandidates(recordings, amendmentsRaw, known)
  ).candidates.map((c) => c.url);
}

type Resolution =
  | "approved-baseline"
  | "approve-under-decision"
  | "staged-unverified-link"
  | "pending-owner-decision"
  | "blocked-broken-link";

export async function buildQuestionReferences(inputs: QuestionReferenceInputs) {
  const manifest = catalogReview
    .parse(inputs.manifest)
    .entries.filter((e) => e.kind === "question");
  const baseline = baselineInventory.parse(inputs.baseline);
  const approvals = questionApprovalFile.parse(inputs.approvals);
  const roadmaps = validateRoadmapSeed(inputs.roadmapDefinitions).roadmaps;
  const recheck = questionLinkRecheck.parse(inputs.linkRecheck);
  const relations = questionRelationsReview.parse(inputs.relations);
  const listings = z.array(approvedListing).parse(
    z
      .array(z.unknown())
      .parse(inputs.approvedListings)
      .filter((r) => (r as { kind?: string }).kind === "listing"),
  );
  const listingTags = new Map(listings.map((l) => [l.data.slug, l.data.tags]));
  const plan = z
    .object({
      entityTargets: z.array(
        z.object({ entity: z.string(), before: z.number(), floor: z.number() }),
      ),
      facets: z.object({
        topics: z.array(
          z
            .object({ id: z.string(), questionTarget: z.number() })
            .passthrough(),
        ),
        languages: z.array(
          z
            .object({ id: z.string(), questionTarget: z.number() })
            .passthrough(),
        ),
      }),
    })
    .passthrough()
    .parse(inputs.plan);
  const target = plan.entityTargets.find(
    (e) => e.entity === "public-question-references",
  );
  if (!target) throw new QuestionReferenceError("question-plan-target-missing");

  if (
    manifest.some(
      (e) => !(QUESTION_SOURCE_IDS as readonly string[]).includes(e.sourceId),
    )
  )
    throw new QuestionReferenceError("question-source-not-cleared");
  const records = await recordedQuestions(inputs.recordings);
  const groups = new Map(
    baseline.entries
      .filter((e) => e.kind === "question")
      .map((e) => [`${e.sourceId}|${e.sourceKey}`, e]),
  );
  const links = new Map(recheck.links.map((l) => [l.url, l]));
  const decisionByKey = new Map<string, string>();
  for (const decision of approvals.decisions)
    for (const item of decision.entries)
      decisionByKey.set(`${decision.sourceId}|${item.sourceKey}`, decision.id);
  const roadmap = roadmaps.find((r) => r.slug === relations.roadmapSlug);
  if (!roadmap) throw new QuestionReferenceError("question-roadmap-missing");
  const nodeByQuestion = new Map<string, { key: string; listings: string[] }>();
  for (const node of roadmap.nodes)
    for (const t of node.targets)
      if (t.kind === "question")
        nodeByQuestion.set(t.slug, {
          key: node.key,
          listings: node.targets
            .filter((x) => x.kind === "listing")
            .map((x) => x.slug),
        });
  for (const [topic, items] of Object.entries(relations.topicListings))
    for (const item of items)
      if (!listingTags.get(item.slug)?.includes(topic))
        throw new QuestionReferenceError(
          "question-relation-listing-unreviewed",
        );

  // Group every manifest record by its canonical outbound URL.
  const byUrl = new Map<string, Array<(typeof manifest)[number]>>();
  for (const entry of manifest) {
    const id = `${entry.sourceId}|${entry.sourceKey}`;
    const record = records.get(id);
    const group = groups.get(id);
    if (
      !record ||
      hashRecord(record) !== entry.contentHash ||
      record.externalUrl !== entry.url ||
      record.title !== entry.title ||
      !group ||
      group.contentHash !== entry.contentHash
    )
      throw new QuestionReferenceError("question-references-input-mismatch");
    if (!LEETCODE.test(entry.url) || isPermanentlyLinkOnly({ url: entry.url }))
      throw new QuestionReferenceError("question-outbound-url");
    // Parsed question records never carry a statement or solution.
    if ("body" in record || "description" in record)
      throw new QuestionReferenceError("question-text");
    byUrl.set(entry.url, [...(byUrl.get(entry.url) ?? []), entry]);
  }

  const questions = [...byUrl.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([url, entries]) => {
      const owners = entries.filter(
        (e) =>
          groups.get(`${e.sourceId}|${e.sourceKey}`)?.group !==
          "duplicate-reference",
      );
      if (owners.length !== 1)
        throw new QuestionReferenceError("question-canonical-ambiguous");
      const owner = owners[0] as (typeof entries)[number];
      const ownerId = `${owner.sourceId}|${owner.sourceKey}`;
      const record = records.get(ownerId) as IngestQuestion;
      const group = groups.get(ownerId)?.group;
      const link = links.get(url);
      if (!link)
        throw new QuestionReferenceError("question-link-recheck-missing");
      const decision = decisionByKey.get(ownerId) ?? null;
      let resolution: Resolution;
      let reason: string;
      if (link.status === "broken") {
        resolution = "blocked-broken-link";
        reason = `${link.method} recheck returned HTTP ${link.httpStatus}; the reference is not published until a reviewer confirms a replacement URL.`;
      } else if (group === "historical-approved") {
        resolution = "approved-baseline";
        reason =
          "Public in the restored production baseline before this batch; identity and saved work are preserved.";
      } else if (group === "pending" && decision && link.status !== "healthy") {
        // OD-3X-03 item 4: a new record without a verified link stays staged.
        resolution = "staged-unverified-link";
        reason = `Covered by owner decision ${decision}, but no permitted check verified the link (${link.attempts.map((a) => `${a.method} ${a.httpStatus ?? "no response"}`).join(", ")}). It stays staged, is not published as new and does not count toward the floor.`;
      } else if (group === "pending" && decision) {
        resolution = "approve-under-decision";
        reason = `Prepared for owner decision ${decision}; applied through question-approve on disposable databases only. Production waits for prompt 20 and the recorded operator authorization.`;
      } else if (group === "pending") {
        resolution = "pending-owner-decision";
        reason = `Rights, fields and provenance pass, but no owner decision covers this record and its link is ${link.status} (${link.attempts.map((a) => `${a.method} ${a.httpStatus ?? "no response"}`).join(", ")}). It stays pending.`;
      } else throw new QuestionReferenceError("question-baseline-group");
      const slug = LEETCODE.exec(url)?.[1] as string;
      const node = nodeByQuestion.get(slug);
      const related = new Map<string, string>();
      for (const listing of node?.listings ?? [])
        related.set(
          listing,
          `Listing target of reviewed roadmap node ${relations.roadmapSlug}/${node?.key}, which also targets this question.`,
        );
      for (const item of relations.topicListings[
        record.topicId as (typeof TOPIC_IDS)[number]
      ] ?? [])
        if (!related.has(item.slug)) related.set(item.slug, item.basis);
      for (const listing of related.keys())
        if (!listingTags.has(listing))
          throw new QuestionReferenceError("question-relation-listing-missing");
      return {
        url,
        slug,
        title: record.title,
        topicId: record.topicId,
        patternId: record.patternId,
        difficulty: record.difficulty,
        languages: [] as string[],
        companies: [] as string[],
        owner: {
          sourceId: owner.sourceId,
          sourceKey: owner.sourceKey,
          contentHash: owner.contentHash,
          listMemberships: record.listMemberships,
        },
        resolution,
        decision: resolution === "approve-under-decision" ? decision : null,
        reason,
        link: {
          checkedAt: link.checkedAt,
          status: link.status,
          httpStatus: link.httpStatus,
          method: link.method,
          attempts: link.attempts,
        },
        // Merged duplicates: the same canonical LeetCode URL and slug, owned
        // by another cleared source. Memberships keep their own provenance.
        duplicates: entries
          .filter((e) => e !== owner)
          .map((e) => {
            const dup = records.get(
              `${e.sourceId}|${e.sourceKey}`,
            ) as IngestQuestion;
            return {
              sourceId: e.sourceId,
              sourceKey: e.sourceKey,
              contentHash: e.contentHash,
              listMemberships: dup.listMemberships,
              evidence: `Same canonical URL and LeetCode slug "${slug}" as ${owner.sourceId}:${owner.sourceKey}; merged into that record.`,
            };
          }),
        listMembershipsAcrossSources: [
          ...new Set(
            entries.flatMap(
              (e) =>
                (records.get(`${e.sourceId}|${e.sourceKey}`) as IngestQuestion)
                  .listMemberships,
            ),
          ),
        ].sort(),
        roadmapNodes: node
          ? [
              {
                roadmapSlug: relations.roadmapSlug,
                nodeKey: node.key,
                basis:
                  "Explicit question target in the reviewed roadmap definition.",
              },
            ]
          : [],
        relatedListings: [...related.entries()].map(([slug, basis]) => ({
          slug,
          basis,
        })),
      };
    });

  const staged = await amendmentCandidates(
    inputs.recordings,
    inputs.amendments,
    new Set(questions.map((q) => q.url)),
  );
  const isPublic = (r: Resolution) =>
    r === "approved-baseline" || r === "approve-under-decision";
  const count = (filter: (q: (typeof questions)[number]) => boolean) =>
    questions.filter(filter).length;
  const minimumTopic = DIRECTORY_GUARD.minimumQuestions.topic;
  const minimumLanguage = DIRECTORY_GUARD.minimumQuestions.language;
  const topics = plan.facets.topics.map((facet) => {
    const inTopic = questions.filter((q) => q.topicId === facet.id);
    const prepared = inTopic.filter((q) => isPublic(q.resolution)).length;
    return {
      id: facet.id,
      approvedBaseline: inTopic.filter(
        (q) => q.resolution === "approved-baseline",
      ).length,
      preparedPublic: prepared,
      stagedUnverifiedLink: inTopic.filter(
        (q) => q.resolution === "staged-unverified-link",
      ).length,
      pendingOwnerDecision: inTopic.filter(
        (q) => q.resolution === "pending-owner-decision",
      ).length,
      stagedAmendmentCandidates: staged.candidates.filter(
        (c) => c.topicId === facet.id,
      ).length,
      clearedTotal: inTopic.length,
      minimum: minimumTopic,
      meetsMinimum: prepared >= minimumTopic,
      gapToMinimum: Math.max(0, minimumTopic - prepared),
      planTarget: facet.questionTarget,
      gapToPlanTarget: Math.max(0, facet.questionTarget - prepared),
      relatedListings: (
        relations.topicListings[facet.id as (typeof TOPIC_IDS)[number]] ?? []
      ).length,
      gapNote:
        relations.topicGaps[facet.id as (typeof TOPIC_IDS)[number]] ?? null,
    };
  });
  const languages = PROGRAMMING_LANGUAGE_IDS.map((id) => ({
    id,
    evidencedQuestions: count((q) => q.languages.includes(id)),
    minimum: minimumLanguage,
    meetsMinimum: false,
    gapToMinimum: minimumLanguage,
    planTarget:
      plan.facets.languages.find((facet) => facet.id === id)?.questionTarget ??
      0,
  }));
  const prepared = count((q) => isPublic(q.resolution));
  const baselinePublic = count((q) => q.resolution === "approved-baseline");
  const newVerifiedPublic = count(
    (q) => q.resolution === "approve-under-decision",
  );
  const candidateLinks = staged.candidates.map((c) => {
    const link = links.get(c.url);
    if (!link)
      throw new QuestionReferenceError("question-link-recheck-missing");
    return {
      ...c,
      sourceId: staged.amendments.sourceId,
      sourceCommit: staged.amendments.sourceCommit,
      decision: staged.amendments.decision,
      resolution: "staged-amendment-candidate" as const,
      reason: `Allowed by the ${staged.amendments.decision} path amendment. Staged: link ${link.status} (${link.attempts.map((a) => `${a.method} ${a.httpStatus ?? "no response"}`).join(", ")}) and no cleared source supplies difficulty or pattern.`,
      link: {
        checkedAt: link.checkedAt,
        status: link.status,
        httpStatus: link.httpStatus,
        method: link.method,
        attempts: link.attempts,
      },
    };
  });
  const allLinks = [
    ...questions.map((q) => q.link),
    ...candidateLinks.map((c) => c.link),
  ];
  return {
    version: 1 as const,
    inputs: inputs.hashes,
    sources: QUESTION_SOURCE_IDS.map((id) => ({
      sourceId: id,
      sourceCommit: INGESTION_SOURCES[id].pinnedCommit,
      license: INGESTION_SOURCES[id].licenseId,
      allowedFields: [
        "title",
        "topicId",
        "patternId",
        "difficulty",
        "listMemberships",
        "externalUrl",
      ],
    })),
    summary: {
      manifestRecords: manifest.length,
      canonicalQuestions: questions.length,
      duplicateReferencesMerged: questions.reduce(
        (n, q) => n + q.duplicates.length,
        0,
      ),
      approvedBaseline: count((q) => q.resolution === "approved-baseline"),
      approveUnderDecision: count(
        (q) => q.resolution === "approve-under-decision",
      ),
      pendingOwnerDecision: count(
        (q) => q.resolution === "pending-owner-decision",
      ),
      stagedUnverifiedLink: count(
        (q) => q.resolution === "staged-unverified-link",
      ),
      blockedBrokenLink: count((q) => q.resolution === "blocked-broken-link"),
      stagedAmendmentCandidates: candidateLinks.length,
      baselinePublic,
      newVerifiedPublic,
      preparedPublic: prepared,
      linkStatus: Object.fromEntries(
        ["healthy", "moved", "broken", "unverified"].map((s) => [
          s,
          allLinks.filter((l) => l.status === s).length,
        ]),
      ),
      linkMethod: Object.fromEntries(
        ["HEAD", "GET-discard-body"].map((m) => [
          m,
          allLinks.filter((l) => l.method === m).length,
        ]),
      ),
      withRoadmapNode: count((q) => q.roadmapNodes.length > 0),
      withRelatedListing: count((q) => q.relatedListings.length > 0),
      withLanguage: count((q) => q.languages.length > 0),
      withCompany: count((q) => q.companies.length > 0),
    },
    shortfall: {
      entity: "public-question-references",
      decision: "OD-3X-03",
      before: target.before,
      floor: target.floor,
      // Pre-existing public records are reported separately (OD-3X-03 item 4).
      baselinePublic,
      newVerifiedPublic,
      countedTowardFloor: prepared,
      shortfall: Math.max(0, target.floor - prepared),
      maximumFromClearedSources: questions.length + candidateLinks.length,
      shortfallAtMaximum: Math.max(
        0,
        target.floor - questions.length - candidateLinks.length,
      ),
      amendment: {
        decision: staged.amendments.decision,
        sourceId: staged.amendments.sourceId,
        sourceCommit: staged.amendments.sourceCommit,
        files: staged.amendments.files.length,
        rejectedFiles: staged.amendments.rejectedFiles.length,
        linksAlreadyCleared: staged.alreadyCleared,
        stagedCandidates: candidateLinks.length,
      },
      nextLawfulSources: relations.nextLawfulSources,
    },
    coverage: {
      topicMinimum: minimumTopic,
      languageMinimum: minimumLanguage,
      languageEvidence: relations.languageEvidence,
      topics,
      languages,
    },
    questions,
    stagedCandidates: candidateLinks,
  };
}

export type QuestionReferences = Awaited<
  ReturnType<typeof buildQuestionReferences>
>;

const INPUT_FILES = {
  manifest: "data/prepkit-seed/repository-catalog.json",
  amendments: QUESTION_PATH_AMENDMENTS_FILE,
  baseline: QUESTION_BASELINE_INVENTORY_FILE,
  approvals: "data/prepkit-seed/question-approvals.json",
  roadmapDefinitions: "data/prepkit-seed/roadmap-definitions.json",
  linkRecheck: QUESTION_LINK_RECHECK_FILE,
  relations: QUESTION_RELATIONS_REVIEW_FILE,
  plan: "data/prepkit-seed/catalog-3x-plan.json",
} as const;

/** Reads the pinned inputs and binds each by the SHA-256 of its bytes. */
export async function readQuestionReferenceInputs(
  options: { approvedListings?: string; recordings?: string } = {},
): Promise<QuestionReferenceInputs> {
  const raw: Record<string, unknown> = {};
  const hashes: Record<string, string> = {};
  for (const [name, file] of Object.entries(INPUT_FILES)) {
    const bytes = await readFile(file);
    hashes[name] = sha256Hex(bytes);
    raw[name] = JSON.parse(bytes.toString("utf8"));
  }
  return {
    manifest: raw.manifest,
    amendments: raw.amendments,
    baseline: raw.baseline,
    approvals: raw.approvals,
    roadmapDefinitions: raw.roadmapDefinitions,
    linkRecheck: raw.linkRecheck,
    relations: raw.relations,
    plan: raw.plan,
    hashes,
    // Validated by membership, not bound by hash: every catalog import
    // rewrites its review timestamps without changing the reviewed slugs.
    approvedListings: JSON.parse(
      await readFile(
        options.approvedListings ?? "data/prepkit-seed/approved.json",
        "utf8",
      ),
    ),
    recordings: options.recordings ?? "data/prepkit-seed/repository-recordings",
  };
}

/** Fails closed unless the checked-in plan equals a fresh rebuild. */
export async function verifyQuestionReferences(
  stored: unknown,
  inputs: QuestionReferenceInputs,
) {
  const rebuilt = await buildQuestionReferences(inputs);
  if (JSON.stringify(stored) !== JSON.stringify(rebuilt))
    throw new QuestionReferenceError("question-references-stale");
  return rebuilt;
}

/**
 * Approval guard: a decision may run only against a current plan in which
 * every one of its entries is either already public or prepared under that
 * exact decision, with the same content hash, and no broken link.
 */
export function assertDecisionPrepared(
  references: QuestionReferences,
  approvals: unknown,
  decisionId: string,
  now = new Date(),
) {
  const decision = questionApprovalFile
    .parse(approvals)
    .decisions.find((d) => d.id === decisionId);
  if (!decision) throw new QuestionReferenceError("approval-decision-missing");
  const byKey = new Map<string, QuestionReferences["questions"][number]>();
  for (const q of references.questions) {
    byKey.set(`${q.owner.sourceId}|${q.owner.sourceKey}`, q);
    for (const d of q.duplicates) byKey.set(`${d.sourceId}|${d.sourceKey}`, q);
  }
  for (const item of decision.entries) {
    const id = `${decision.sourceId}|${item.sourceKey}`;
    const q = byKey.get(id);
    const own = q?.owner.sourceId === decision.sourceId;
    const hashOk = own
      ? q?.owner.contentHash === item.contentHash
      : q?.duplicates.some(
          (d) =>
            `${d.sourceId}|${d.sourceKey}` === id &&
            d.contentHash === item.contentHash,
        );
    if (
      !q ||
      !hashOk ||
      q.url !== item.url ||
      q.resolution === "blocked-broken-link" ||
      // A newly prepared record needs a verified link inside the window.
      (own &&
        q.resolution === "approve-under-decision" &&
        (q.link.status !== "healthy" ||
          now.getTime() - Date.parse(q.link.checkedAt) >
            QUESTION_LINK_FRESHNESS_DAYS * 86400000 ||
          now.getTime() < Date.parse(q.link.checkedAt))) ||
      (own &&
        q.resolution !== "approved-baseline" &&
        !(
          q.resolution === "approve-under-decision" &&
          q.decision === decision.id
        ))
    )
      throw new QuestionReferenceError("question-references-decision-mismatch");
  }
}

/**
 * Guarded, sequential recheck of every canonical question URL and every
 * staged amendment candidate. HEAD first; when a host refuses HEAD (any
 * status other than 2xx, 404 or 410), one guarded GET whose body is
 * discarded at the status line (OD-3X-03 item 4). Both attempts are kept.
 */
export async function recheckQuestionLinks(
  manifestRaw: unknown,
  options: {
    check?: (
      url: string,
      sourceId: QuestionSourceId,
      method: "HEAD" | "GET",
    ) => Promise<LinkResult>;
    candidates?: string[];
    delayMs?: number;
    now?: () => Date;
  } = {},
) {
  const check =
    options.check ??
    ((url: string, sourceId: QuestionSourceId, method: "HEAD" | "GET") =>
      checkRepositoryLink(url, sourceId, new Date(), method));
  const now = options.now ?? (() => new Date());
  const manifest = catalogReview
    .parse(manifestRaw)
    .entries.filter((e) => e.kind === "question");
  const seen = new Map<string, QuestionSourceId>();
  for (const entry of manifest)
    if (!seen.has(entry.url))
      seen.set(entry.url, z.enum(QUESTION_SOURCE_IDS).parse(entry.sourceId));
  for (const url of options.candidates ?? [])
    if (!seen.has(url)) seen.set(url, "tech-interview-handbook");
  const started = now();
  const pause = async () => {
    if (options.delayMs !== 0)
      await new Promise((resolve) =>
        setTimeout(resolve, options.delayMs ?? 1000),
      );
  };
  const links: z.infer<typeof linkRecord>[] = [];
  for (const [url, sourceId] of [...seen.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (links.length) await pause();
    const attempts: z.infer<typeof linkAttempt>[] = [];
    for (const method of ["HEAD", "GET"] as const) {
      if (method === "GET") {
        const head = attempts[0];
        if (!head || head.status === "healthy" || head.status === "broken")
          break;
        await pause();
      }
      const result = await check(url, sourceId, method);
      if (result.url !== url)
        throw new QuestionReferenceError("question-link-canonical-changed");
      attempts.push({
        method: method === "HEAD" ? "HEAD" : "GET-discard-body",
        checkedAt: result.checkedAt.toISOString(),
        status: result.status,
        httpStatus: result.httpStatus,
      });
    }
    const final = attempts[attempts.length - 1] as (typeof attempts)[number];
    links.push({
      url,
      sourceId,
      checkedAt: final.checkedAt,
      status: final.status,
      httpStatus: final.httpStatus,
      method: final.method,
      attempts,
    });
  }
  return questionLinkRecheck.parse({
    version: 2,
    decision: "OD-3X-03",
    method: "guarded-head-then-get-discard-body",
    freshnessDays: QUESTION_LINK_FRESHNESS_DAYS,
    checkedAt: started.toISOString(),
    links,
  });
}
