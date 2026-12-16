import { z } from "zod";
import {
  DIRECTORY_FAMILIES,
  DIRECTORY_GUARD,
  type DirectoryFamily,
} from "../../src/lib/prepkit/directory-pages";
import { LISTING_TYPE_IDS } from "../../src/lib/prepkit/registries";
import { approvedRecord } from "./import";
import {
  companySlug,
  originalMatchesCandidate,
  pageFacets,
  recordMatchesFacets,
} from "./page-candidates";
import { canonicalUrl, digest } from "./seed-evidence";

const page = z
  .object({
    id: z.string().min(1),
    family: z.string(),
    name: z.string(),
    firstTranche: z.boolean(),
    minimum: z.record(z.number().int().positive()),
    facets: pageFacets.optional(),
  })
  .passthrough();

/** Reviewed roadmap evidence for role pages: one entry per roadmap. */
const reviewedRoadmap = z
  .object({ roleId: z.string().min(1), nodes: z.number().int().min(0) })
  .strict();

/**
 * 3x prompt 14: prepared-public question references and reviewed company
 * process facts. A question counts toward a language or company page only
 * when its own reviewed record names that language or company; a guessed
 * association never counts.
 */
const publicQuestion = z
  .object({
    slug: z.string().min(1),
    topicId: z.string().min(1),
    languages: z.array(z.string()),
    companies: z.array(z.string()),
  })
  .strict();
const reviewedCompany = z
  .object({ slug: z.string().min(1), processes: z.number().int().min(0) })
  .strict();
/**
 * Content-depth program, operator decision 2026-12-09: PrepKit original
 * practice questions count toward the question minimum of topic and language
 * pages only, exactly as the runtime guard counts them
 * (`countedOriginalQuestions` in `src/lib/prepkit/directory-pages.ts`): a
 * topic page takes originals with its `topicId`, a language page takes
 * originals with its `languageId`. They never count for company pages, and
 * no threshold in `DIRECTORY_GUARD` changes. Coverage reads the validated
 * seed files (`./original-questions.ts`); publication still needs the page
 * to select them and the importer to approve them.
 */
const preparedOriginal = z
  .object({
    slug: z.string().min(1),
    topicId: z.string().min(1),
    languageId: z.string().min(1).nullable(),
  })
  .strict();
export type CoverageExtras = {
  questions?: unknown;
  companies?: unknown;
  /** `preparedOriginalCoverage` output; see `preparedOriginal`. */
  originals?: unknown;
};

/**
 * The same checks, in the same order, as `loadPage` in
 * `src/server/prepkit/directory-pages.ts`, applied to reviewed counts. Returns
 * the failing guard checks; an empty list means the data alone would pass.
 */
export function runtimeGuardFailures(
  family: string,
  available: Record<string, number>,
): string[] {
  if (!DIRECTORY_FAMILIES.includes(family as DirectoryFamily))
    return [`unknown family ${family}`];
  const f = family as DirectoryFamily;
  const failures: string[] = [];
  const need = (key: string, minimum: number) => {
    if ((available[key] ?? 0) < minimum)
      failures.push(`${available[key] ?? 0}/${minimum} ${key}`);
  };
  need("listings", DIRECTORY_GUARD.minimumListings[f]);
  if (f === "best") {
    need("types", DIRECTORY_GUARD.bestListingTypes);
    need("publishers", DIRECTORY_GUARD.bestPublishers);
  }
  if (f === "role") {
    need("roadmaps", 1);
    need("nodes", DIRECTORY_GUARD.roleRoadmapNodes);
  }
  if (f === "topic" || f === "language")
    need("questions", DIRECTORY_GUARD.minimumQuestions[f]);
  if (f === "company") {
    need("processes", 1);
    need("questions", DIRECTORY_GUARD.minimumQuestions.company);
  }
  return failures;
}

/** Counts only reviewed manifests, never repository staging or disposable probe
 * rows. Numerical coverage is distinct from publication and editorial readiness. */
export function seedCoverage(
  rawPages: unknown,
  rawApproved: unknown,
  now = new Date(),
  rawRoadmaps: unknown = [],
  extras: CoverageExtras = {},
) {
  const pages = z.array(page).parse(rawPages);
  const publicQuestions = z.array(publicQuestion).parse(extras.questions ?? []);
  const reviewedCompanies = z
    .array(reviewedCompany)
    .parse(extras.companies ?? []);
  const originals = z.array(preparedOriginal).parse(extras.originals ?? []);
  const records = z.array(approvedRecord).parse(rawApproved);
  const roadmaps = z.array(reviewedRoadmap).parse(rawRoadmaps);
  const pageIds = new Set(pages.map((p) => p.id));
  if (pageIds.size !== pages.length) throw new Error("duplicate-coverage-page");
  const identities = new Set<string>();
  const counts = { listings: 0, companies: 0, questions: 0, roadmaps: 0 };
  const types = Object.fromEntries(LISTING_TYPE_IDS.map((type) => [type, 0]));
  const sources = new Map<
    string,
    { entity: string; source: string; usageBasis: string; count: number }
  >();
  for (const record of records) {
    const evidence = record.evidence;
    const url =
      record.kind === "listing"
        ? record.data.url
        : record.kind === "question"
          ? record.data.externalUrl
          : evidence.sourceUrl;
    const identity = canonicalUrl(url);
    if (identities.has(identity)) throw new Error("duplicate-coverage-record");
    identities.add(identity);
    if (digest(JSON.stringify(evidence.sourceFacts)) !== evidence.contentHash)
      throw new Error("coverage-evidence-integrity");
    for (const stamp of [
      evidence.fetchedAt,
      evidence.reviewedAt,
      evidence.linkCheckedAt,
    ]) {
      const age = now.getTime() - Date.parse(stamp);
      if (age < 0 || age > 30 * 86400000)
        throw new Error("stale-coverage-evidence");
    }
    if (evidence.launchPages.some((id) => !pageIds.has(id)))
      throw new Error("unknown-coverage-page");
    if (record.kind === "listing") {
      counts.listings++;
      types[record.data.type] = (types[record.data.type] ?? 0) + 1;
    } else if (record.kind === "company") counts.companies++;
    else counts.questions++;
    const source =
      record.kind !== "company" && record.data.sourceRepo
        ? record.data.sourceRepo
        : new URL(evidence.sourceUrl).hostname;
    const key = `${record.kind}:${source}:${evidence.usageBasis}`;
    const row = sources.get(key) ?? {
      entity: record.kind,
      source,
      usageBasis: evidence.usageBasis,
      count: 0,
    };
    row.count++;
    sources.set(key, row);
  }
  const coverage = pages.map((p) => {
    // Reviewed evidence names a page explicitly; a registry candidate also
    // counts every reviewed record that carries all of its facets.
    const associated = records.filter(
      (r) =>
        r.evidence.launchPages.includes(p.id) ||
        recordMatchesFacets(r, p.facets),
    );
    const roleRoadmaps = p.facets?.role
      ? roadmaps.filter((roadmap) => roadmap.roleId === p.facets?.role)
      : [];
    const listings = associated.filter((r) => r.kind === "listing");
    const companies = associated.filter((r) => r.kind === "company");
    const facets = p.facets;
    // Prepared-public references outside the approved manifest. Same facet
    // rule as manifest questions: a topic-only page takes its topic; a
    // language or company page takes only explicitly evidenced questions.
    const extraQuestions = facets
      ? publicQuestions.filter((q) =>
          facets.company
            ? q.companies.includes(facets.company) &&
              !facets.category &&
              !facets.role &&
              !facets.language
            : facets.language
              ? q.languages.includes(facets.language) &&
                (!facets.topic || facets.topic === q.topicId) &&
                !facets.category &&
                !facets.role
              : facets.topic === q.topicId && !facets.category && !facets.role,
        ).length
      : 0;
    // Same rule as the runtime guard: topic and language families only.
    const originalQuestions = originals.filter((q) =>
      originalMatchesCandidate(p.family, facets, q),
    ).length;
    const extraCompanies = facets?.company
      ? reviewedCompanies.filter((c) => c.slug === facets.company)
      : [];
    const available: Record<string, number> = {
      listings: listings.length,
      types: new Set(
        listings.map((r) => r.data.type).filter((type) => type !== "unknown"),
      ).size,
      publishers: new Set(
        // Older exports predate the separate publisher field. Preserve their
        // recorded coverage basis; explicit unknown publishers never add one.
        listings.flatMap((r) => {
          const publisher =
            r.data.publisher === undefined
              ? r.data.attribution.party
              : r.data.publisher;
          return publisher ? [publisher.trim().toLowerCase()] : [];
        }),
      ).size,
      questions:
        associated.filter((r) => r.kind === "question").length +
        extraQuestions +
        originalQuestions,
      processes:
        companies.filter((r) => r.data.interviewProcess.length > 0).length +
        extraCompanies.filter((c) => c.processes > 0).length,
      policies: companies.length + extraCompanies.length,
      roadmaps: roleRoadmaps.length,
      nodes: Math.max(0, ...roleRoadmaps.map((roadmap) => roadmap.nodes)),
    };
    const approvedCounts = Object.fromEntries(
      Object.keys(p.minimum).map((key) => [key, available[key] ?? 0]),
    );
    const missing = Object.entries(p.minimum).filter(
      ([key, minimum]) => (approvedCounts[key] ?? 0) < minimum,
    );
    const guardFailures = runtimeGuardFailures(p.family, available);
    const launchEligible = missing.length === 0 && guardFailures.length === 0;
    return {
      ...p,
      approvedCounts,
      numericMinimumMet: missing.length === 0,
      // Computed from the runtime guard thresholds. Eligible means reviewed
      // data can satisfy the public guard; publication still needs approved
      // eight-locale page editorial, so this never authorizes indexing.
      launchEligible,
      reason: missing.length
        ? `Below minimum: ${missing.map(([key, minimum]) => `${approvedCounts[key]}/${minimum} ${key}`).join(", ")}.`
        : guardFailures.length
          ? `Below runtime guard: ${guardFailures.join(", ")}.`
          : "Reviewed data meets the runtime guard; approved page editorial is still required.",
    };
  });
  return {
    version: 1,
    evaluatedAt: now.toISOString(),
    eligibility: familyEligibility(coverage),
    basis: "reviewed-manifest; database publication is verified separately",
    counts,
    listingTypes: types,
    sources: [...sources.values()].sort((a, b) =>
      `${a.entity}:${a.source}`.localeCompare(`${b.entity}:${b.source}`),
    ),
    shortfalls: {
      listings: Math.max(0, 500 - counts.listings),
      companies: Math.max(0, 60 - counts.companies),
      questions: Math.max(0, 500 - counts.questions),
    },
    pages: coverage,
  };
}

/**
 * 3x prompt 14: per family, the candidate count, the launch-eligible count and
 * how many candidates fail each unmet requirement (one candidate can fail
 * several). Requirement keys are the minimum/guard keys, such as `questions`.
 */
export function familyEligibility(
  pages: ReadonlyArray<{
    family: string;
    launchEligible: boolean;
    approvedCounts: Record<string, number>;
    minimum: Record<string, number>;
    reason: string;
  }>,
) {
  return Object.fromEntries(
    DIRECTORY_FAMILIES.map((family) => {
      const rows = pages.filter((p) => p.family === family);
      const failing: Record<string, number> = {};
      for (const row of rows) {
        if (row.launchEligible) continue;
        const keys = new Set<string>();
        for (const [key, minimum] of Object.entries(row.minimum))
          if ((row.approvedCounts[key] ?? 0) < minimum) keys.add(key);
        for (const match of row.reason.matchAll(/\d+\/\d+ ([a-zA-Z]+)/g))
          if (match[1]) keys.add(match[1]);
        for (const key of keys) failing[key] = (failing[key] ?? 0) + 1;
      }
      return [
        family,
        {
          candidates: rows.length,
          eligible: rows.filter((p) => p.launchEligible).length,
          failing: Object.fromEntries(
            Object.entries(failing).sort(([a], [b]) => a.localeCompare(b)),
          ),
        },
      ];
    }),
  ) as Record<
    DirectoryFamily,
    { candidates: number; eligible: number; failing: Record<string, number> }
  >;
}

/** One `{ roleId, nodes }` entry per reviewed roadmap definition. */
export function preparedRoadmapCoverage(raw: unknown) {
  return z
    .object({
      roadmaps: z.array(
        z
          .object({ roleId: z.string().min(1), nodes: z.array(z.unknown()) })
          .passthrough(),
      ),
    })
    .passthrough()
    .parse(raw)
    .roadmaps.map((roadmap) => ({
      roleId: roadmap.roleId,
      nodes: roadmap.nodes.length,
    }));
}

/** Validated PrepKit original questions, reduced to the guard's fields. */
export function preparedOriginalCoverage(
  questions: ReadonlyArray<{
    slug: string;
    topicId: string;
    languageId: string | null;
  }>,
) {
  return questions.map(({ slug, topicId, languageId }) => ({
    slug,
    topicId,
    languageId,
  }));
}

/** Prepared-public question references only (baseline or owner decision). */
export function preparedQuestionCoverage(raw: unknown) {
  return z
    .object({
      questions: z.array(
        z
          .object({
            slug: z.string().min(1),
            topicId: z.string().min(1),
            languages: z.array(z.string()),
            companies: z.array(z.string()),
            resolution: z.string(),
          })
          .passthrough(),
      ),
    })
    .passthrough()
    .parse(raw)
    .questions.filter(
      (q) =>
        q.resolution === "approved-baseline" ||
        q.resolution === "approve-under-decision",
    )
    .map(({ slug, topicId, languages, companies }) => ({
      slug,
      topicId,
      languages,
      companies,
    }));
}

/**
 * Mirrors `scripts/seed-prepkit-company-policies.mjs`: each register or
 * revision row yields its recorded process stages, or one stage summarizing
 * the rounds it covers, so every reviewed company has a dated process.
 */
export function preparedCompanyCoverage(register: unknown, revisions: unknown) {
  const row = z
    .object({
      company: z.string().min(1),
      processStages: z.array(z.unknown()).nullish(),
    })
    .passthrough();
  const rows = [
    ...z.array(row).parse(register),
    ...z
      .object({ rows: z.array(row) })
      .passthrough()
      .parse(revisions).rows,
  ];
  const processes = new Map<string, number>();
  for (const entry of rows) {
    const slug = companySlug(entry.company);
    if (!slug) continue;
    processes.set(
      slug,
      (processes.get(slug) ?? 0) + (entry.processStages?.length ?? 1),
    );
  }
  return [...processes.keys()]
    .sort()
    .map((slug) => ({ slug, processes: processes.get(slug) ?? 0 }));
}
