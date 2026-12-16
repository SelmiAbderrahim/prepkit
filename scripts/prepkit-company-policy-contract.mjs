import { z } from "zod";

const EXCLUDED_EVIDENCE_HOSTS = new Set([
  "blind.com",
  "glassdoor.com",
  "linkedin.com",
  "teamblind.com",
]);

function excludedEvidenceHost(hostname) {
  const normalized = hostname.toLowerCase().replace(/^www\./, "");
  return [...EXCLUDED_EVIDENCE_HOSTS].some(
    (host) => normalized === host || normalized.endsWith(`.${host}`),
  );
}

const https = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !excludedEvidenceHost(url.hostname)
    );
  }, "Evidence URL must be public HTTPS and use an allowed source");

// 2026-12-10 operator decision: a named human approver may refresh a row from
// the company's own page read by hand. The row records what was actually
// fetched. Clearance hashes may be null only with a stated reason, and only
// for this method; every other method keeps both hashes mandatory.
export const MANUAL_FETCH_METHOD = "manual-fetch-operator-reviewed";
const MAX_EXCERPT_WORDS = 40;
const clearanceHash = z.string().regex(/^[a-f0-9]{64}$/);
const nullHashReason = z.string().trim().min(20).max(600);
const siteOf = (value) =>
  new URL(value).hostname.toLowerCase().replace(/^www\./, "");
const utcDate = (value) =>
  new Date(Date.parse(value)).toISOString().slice(0, 10);

const manualFetchSchema = z
  .object({
    fetchedUrl: https,
    finalUrl: https,
    fetchDate: z.string().date(),
    fetchTools: z.string().trim().min(1).max(300),
    fetchedTextSha256: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    fetchedTextHashBasis: z.string().trim().min(20).max(1000),
    excerpt: z
      .string()
      .trim()
      .min(1)
      .max(400)
      .refine(
        (value) => value.split(/\s+/).length <= MAX_EXCERPT_WORDS,
        "Quoted excerpt must be 40 words or fewer",
      ),
    robotsHashNullReason: nullHashReason.nullable(),
    termsHashNullReason: nullHashReason.nullable(),
    approvalBasis: z.string().trim().min(20).max(600),
  })
  .strict();

const stageSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    format: z.string().trim().min(1).max(200),
    durationMinutes: z.number().int().min(1).max(1440).nullable(),
    notes: z.string().trim().min(1).max(1000),
    sourceUrl: https,
    sourcePublishedAt: z.string().date(),
  })
  .strict();

export const companyPolicyRevisionSchema = z
  .object({
    id: z.string().min(1).max(120),
    company: z.string().trim().min(1).max(160),
    supersedes: z.string().min(1).max(120).nullable(),
    allowsAI: z.enum(["unknown", "yes", "no", "some_rounds"]),
    aiPolicyNotes: z.string().trim().min(1).max(1000),
    roundsAffected: z.array(z.string().trim().min(1).max(120)).min(1).max(30),
    roleScope: z.string().min(1).max(500),
    regionScope: z.string().min(1).max(500),
    proctoringNotes: z.string().max(1000),
    sourceUrl: https,
    sourceTitle: z.string().min(1).max(500),
    sourceDate: z.string().date(),
    sourceDateBasis: z.string().min(1),
    verifiedAt: z.string().date(),
    evidenceStatus: z.enum([
      "unverified",
      "verified_primary",
      "verified_corroborated",
    ]),
    sourceType: z.literal("Official company source"),
    contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    stalenessWindowDays: z.union([z.literal(0), z.literal(90)]),
    staleAfter: z.string().date(),
    publisher: z.string().min(1).max(200),
    fetchedAt: z.string().datetime({ offset: true }),
    acquisitionMethod: z.enum([
      "firecrawl-scrape",
      "official-api",
      MANUAL_FETCH_METHOD,
    ]),
    usageBasis: z.literal("fact"),
    accessDecision: z
      .object({
        robotsUrl: https,
        robotsHash: clearanceHash.nullable(),
        termsUrl: https,
        termsHash: clearanceHash.nullable(),
        checkedAt: z.string().datetime({ offset: true }),
        approvedSourceUrl: https,
        decision: z.literal("facts-only"),
        loginRequired: z.literal(false),
      })
      .strict(),
    processStages: z.array(stageSchema).min(1).max(30),
    processReview: z
      .object({
        decision: z.literal("OD-3X-03"),
        reviewedBy: z.literal("PrepKit acquisition agent"),
        reviewedAt: z.string().datetime({ offset: true }),
        evidenceArtifact: z
          .string()
          .regex(/^data\/prepkit-seed\/[a-z0-9-]+\.json$/),
      })
      .strict()
      .optional(),
    humanReview: z
      .object({
        required: z.literal(true),
        approvedBy: z.string().trim().min(1).nullable(),
        approvedAt: z.string().datetime({ offset: true }).nullable(),
      })
      .strict(),
    manualFetch: manualFetchSchema.optional(),
  })
  .strict();

function validateManualFetch(row, now) {
  const fetch = row.manualFetch;
  if (!fetch) throw new Error("Manual fetch requires recorded fetch evidence");
  if (
    !row.humanReview.approvedBy ||
    !row.humanReview.approvedAt ||
    Date.parse(row.humanReview.approvedAt) > now.getTime()
  )
    throw new Error(
      "Manual fetch requires a named human approver and approval time",
    );
  if (
    row.publisher !== row.company ||
    row.evidenceStatus === "verified_corroborated"
  )
    throw new Error("Manual fetch must cite the company's own official source");
  if (
    fetch.finalUrl !== row.sourceUrl ||
    siteOf(fetch.fetchedUrl) !== siteOf(fetch.finalUrl)
  )
    throw new Error(
      "Manual fetch final URL must be the cited source on the fetched host",
    );
  if (
    fetch.fetchDate !== utcDate(row.fetchedAt) ||
    fetch.fetchDate !== row.verifiedAt
  )
    throw new Error("Manual fetch date must match fetchedAt and verifiedAt");
  if (row.contentHash !== fetch.fetchedTextSha256)
    throw new Error("Manual fetch content hash must match the fetched text");
  for (const [hash, reason] of [
    [row.accessDecision.robotsHash, fetch.robotsHashNullReason],
    [row.accessDecision.termsHash, fetch.termsHashNullReason],
  ])
    if ((hash === null) !== (reason !== null))
      throw new Error("A missing clearance hash needs a stated reason");
}

export function validateCompanyPolicyRevisions(
  baseline,
  manifest,
  now = new Date(),
) {
  if (manifest.version !== 1 || !Array.isArray(manifest.rows))
    throw new Error("Invalid company revision manifest");
  const rowIds = new Set(baseline.map((row) => row.id));
  const observations = new Map(baseline.map((row) => [row.id, row]));
  const superseded = new Set();
  const rows = [];
  for (const raw of manifest.rows) {
    const row = companyPolicyRevisionSchema.parse(raw);
    if (rowIds.has(row.id)) throw new Error("Company row IDs are append-only");
    if (row.acquisitionMethod === MANUAL_FETCH_METHOD)
      validateManualFetch(row, now);
    else if (
      row.manualFetch ||
      row.accessDecision.robotsHash === null ||
      row.accessDecision.termsHash === null
    )
      throw new Error(
        "Only an operator-reviewed manual fetch may omit clearance hashes",
      );
    const agentReviewedUnknown =
      row.processReview &&
      row.allowsAI === "unknown" &&
      row.evidenceStatus === "unverified" &&
      !row.supersedes &&
      Date.parse(row.processReview.reviewedAt) >= Date.parse(row.fetchedAt) &&
      Date.parse(row.processReview.reviewedAt) <= now.getTime();
    if (
      (!row.humanReview.approvedBy || !row.humanReview.approvedAt) &&
      !agentReviewedUnknown
    )
      throw new Error(
        "Publication and source-quality upgrades require human review",
      );
    if (row.evidenceStatus === "unverified" && row.allowsAI !== "unknown")
      throw new Error("Unverified expansion policy must remain unknown");
    const days =
      row.evidenceStatus === "unverified" || row.allowsAI === "unknown"
        ? 0
        : 90;
    if (
      row.stalenessWindowDays !== days ||
      row.staleAfter !==
        new Date(Date.parse(row.verifiedAt) + days * 86400000)
          .toISOString()
          .slice(0, 10)
    )
      throw new Error("Invalid policy refresh window");
    if (
      row.sourceUrl !== row.accessDecision.approvedSourceUrl ||
      Date.parse(row.fetchedAt) < Date.parse(row.accessDecision.checkedAt) ||
      Date.parse(row.fetchedAt) - Date.parse(row.accessDecision.checkedAt) >
        30 * 86400000 ||
      Date.parse(row.fetchedAt) > now.getTime()
    )
      throw new Error("Missing current path-specific acquisition clearance");
    for (const stage of row.processStages) {
      if (
        stage.sourceUrl !== row.sourceUrl ||
        stage.sourcePublishedAt !== row.sourceDate ||
        !row.roundsAffected.includes(stage.name)
      )
        throw new Error("Each process stage needs its own scoped citation");
    }
    if (row.supersedes) {
      const previous = observations.get(row.supersedes);
      if (
        !previous ||
        previous.company !== row.company ||
        superseded.has(row.supersedes)
      )
        throw new Error(
          "Revision must supersede one known observation of the same company",
        );
      superseded.add(row.supersedes);
    }
    observations.set(row.id, row);
    rowIds.add(row.id);
    rows.push(row);
  }
  return { rows, superseded };
}
