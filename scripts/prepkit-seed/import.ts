import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import policyRegister from "../../data/prepkit-seed/ai-policy-register.json";
import { companyData, questionData } from "../../src/lib/prepkit/companies";
import { isPermanentlyLinkOnly } from "../../src/lib/prepkit/ingestion";
import { listingData } from "../../src/lib/prepkit/listings";
import type { DB } from "../../src/server/db/client";
import {
  companies,
  derivedRecords,
  ingestionRuns,
  listings,
  memberRoles,
  questions,
  seedEvidence,
} from "../../src/server/db/schema";
import { writeEditorial } from "../../src/server/prepkit/company-questions";
import { writeListing } from "../../src/server/prepkit/listings";
import { companyFromFacts } from "./policy";
import { canonicalUrl, digest, facts } from "./seed-evidence";
import { originalDescription, score, stage } from "./staging";

const evidence = z
  .object({
    sourceUrl: z.string().url(),
    fetchedAt: z.string().datetime(),
    acquisitionMethod: z.enum([
      "firecrawl-scrape",
      "firecrawl-batch",
      "firecrawl-extract",
      "github-api",
      "git",
    ]),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    usageBasis: z.enum(["fact", "licensed", "public-domain"]),
    reviewedAt: z.string().datetime(),
    reason: z.string().min(3).max(500),
    linkCheckedAt: z.string().datetime(),
    linkStatus: z.literal("healthy"),
    launchPages: z.array(z.string()).max(100),
    sourceFacts: z.record(z.unknown()),
  })
  .strict();
/**
 * 3x prompt 02: room for the 2,500-listing ceiling plus question, company
 * and roadmap records. A bound, not a target; padding is still refused.
 */
export const SEED_MANIFEST_MAX_RECORDS = 3500;
export const SEED_EDITORIAL_MAX_ENTRIES = 2500;
const companyReference = z
  .object({
    companySlug: z.string().min(1).max(80),
    directAnswer: z.string().trim().min(1).max(500),
    sourceUrl: z.string().url(),
    fetchedAt: z.string().datetime(),
  })
  .strict();
export const approvedRecord = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("listing"), data: listingData, evidence })
    .strict(),
  z
    .object({ kind: z.literal("company"), data: companyData, evidence })
    .strict(),
  z
    .object({
      kind: z.literal("question"),
      data: questionData,
      evidence,
      companyReferences: z.array(companyReference).max(100).optional(),
    })
    .strict(),
]);
export type ApprovedRecord = z.infer<typeof approvedRecord>;
const recordUrl = (r: ApprovedRecord) =>
  r.kind === "listing"
    ? r.data.url
    : r.kind === "question"
      ? r.data.externalUrl
      : r.evidence.sourceUrl;

/** The admin is a real existing operator, never a synthetic service identity. */
export async function importSeed(
  db: DB,
  actorId: string,
  rawRecords: unknown,
  options: { dryRun?: boolean; now?: Date } = {},
) {
  const records = z
    .array(approvedRecord)
    .max(SEED_MANIFEST_MAX_RECORDS)
    .parse(rawRecords);
  // Resolve company associations only after this manifest's companies exist.
  records.sort(
    (a, b) =>
      Number(b.kind === "company") - Number(a.kind === "company") ||
      recordUrl(a).localeCompare(recordUrl(b)),
  );
  z.string().uuid().parse(actorId);
  const now = options.now ?? new Date();
  const seen = new Set<string>();
  for (const r of records) {
    const e = r.evidence;
    const urls = [
      e.sourceUrl,
      r.kind === "listing"
        ? r.data.url
        : r.kind === "question"
          ? r.data.externalUrl
          : r.data.sourceUrl,
    ];
    for (const url of urls) {
      if (canonicalUrl(url) !== url || isPermanentlyLinkOnly({ url }))
        throw new Error("unapproved-seed-url");
    }
    if (seen.has(recordUrl(r))) throw new Error("duplicate-seed-source");
    seen.add(recordUrl(r));
    for (const stamp of [e.fetchedAt, e.reviewedAt, e.linkCheckedAt]) {
      const age = now.getTime() - Date.parse(stamp);
      if (age < 0 || age > 30 * 86400000)
        throw new Error("stale-seed-evidence");
    }
    if (digest(JSON.stringify(e.sourceFacts)) !== e.contentHash)
      throw new Error("seed-evidence-integrity");
    if (
      r.kind !== "company" &&
      e.usageBasis === "licensed" &&
      (!r.data.sourceRepo ||
        !r.data.license ||
        !r.data.sourceCommit ||
        !["github-api", "git"].includes(e.acquisitionMethod))
    )
      throw new Error("licensed-provenance-required");
    if (e.usageBasis === "public-domain")
      throw new Error("public-domain-dataset-review-required");
    if (r.kind === "question" && r.companyReferences) {
      if (
        JSON.stringify(r.companyReferences) !==
        JSON.stringify(e.sourceFacts.companyReferences)
      )
        throw new Error("company-reference-evidence-required");
      const companies = new Set<string>();
      for (const reference of r.companyReferences) {
        if (
          canonicalUrl(reference.sourceUrl) !== reference.sourceUrl ||
          isPermanentlyLinkOnly({ url: reference.sourceUrl }) ||
          now.getTime() - Date.parse(reference.fetchedAt) < 0 ||
          now.getTime() - Date.parse(reference.fetchedAt) > 30 * 86400000 ||
          companies.has(reference.companySlug)
        )
          throw new Error("invalid-company-reference");
        companies.add(reference.companySlug);
      }
    }
    if (r.kind === "question" && e.usageBasis !== "licensed")
      throw new Error("question-repository-provenance-required");
    if (r.kind === "question" && r.data.body !== null)
      throw new Error("use-repository-importer-for-question-text");
    if (
      r.kind === "listing" &&
      e.usageBasis === "fact" &&
      !(
        r.data.contentMode === "original" &&
        r.data.sourceRepo === null &&
        r.data.license === null &&
        r.data.attribution.acquisitionMethod === "firecrawl"
      )
    )
      throw new Error("factual-provenance-required");
    if (r.kind === "listing" && e.usageBasis === "fact") {
      const extracted = facts.parse(e.sourceFacts);
      const staged = stage(
        extracted,
        e.sourceUrl,
        "firecrawl-scrape",
        e.fetchedAt,
        e.launchPages,
      );
      if (
        !score(staged, now).eligible ||
        r.data.description !== originalDescription(staged) ||
        r.data.url !== extracted.canonicalUrl ||
        r.data.title !== extracted.title ||
        r.data.type !== extracted.type ||
        r.data.priceModel !== extracted.priceTier ||
        r.data.attribution.contentHash !== e.contentHash ||
        r.data.attribution.sourceUrl !== e.sourceUrl
      )
        throw new Error("fact-publication-mismatch");
    }
    if (r.kind === "company") {
      const mapped = companyFromFacts(
        e.sourceFacts.process,
        policyRegister,
        actorId,
      );
      if (
        e.usageBasis !== "fact" ||
        e.acquisitionMethod !== "firecrawl-scrape" ||
        e.sourceUrl !== mapped.evidence.process.sourceUrl ||
        e.fetchedAt !== mapped.evidence.process.observedAt ||
        JSON.stringify(mapped.evidence) !== JSON.stringify(e.sourceFacts) ||
        JSON.stringify({ ...mapped.data, status: r.data.status }) !==
          JSON.stringify(r.data)
      )
        throw new Error("company-evidence-mismatch");
    }
    if (r.kind === "company" && r.data.salaries.length)
      throw new Error("salary-dataset-review-required");
  }
  const manifestHash = digest(JSON.stringify(records));
  const result = {
    inserted: 0,
    updated: 0,
    unchanged: 0,
    manifestHash,
    dryRun: !!options.dryRun,
  };
  const rollback = new Error("dry-run-rollback");
  try {
    await db.transaction(async (tx) => {
      const [actor] = await tx
        .select()
        .from(memberRoles)
        .where(eq(memberRoles.userId, actorId))
        .for("share");
      if (actor?.role !== "admin") throw new Error("seed-admin-required");
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext('prepkit:firecrawl:seed'))`,
      );
      const [run] = await tx
        .insert(ingestionRuns)
        .values({
          source: "firecrawl",
          sourceRepo: null,
          pinnedCommit: null,
          manifestHash,
          trigger: "cli",
          status: "running",
          startedAt: now,
          requestedBy: actorId,
        })
        .returning();
      if (!run) throw new Error("seed-run-missing");
      for (const record of records) {
        const hash = digest(
          JSON.stringify({
            kind: record.kind,
            ...(record.kind === "question"
              ? { companyReferences: record.companyReferences }
              : {}),
            data: { ...record.data, lastSynced: undefined },
          }),
        );
        const [prior] = await tx
          .select()
          .from(seedEvidence)
          .where(eq(seedEvidence.sourceUrl, recordUrl(record)))
          .orderBy(desc(seedEvidence.createdAt), desc(seedEvidence.id))
          .limit(1);
        if (prior && prior.entityKind !== record.kind)
          throw new Error("seed-aggregate-conflict");
        const table =
          record.kind === "listing"
            ? listings
            : record.kind === "company"
              ? companies
              : questions;
        const [current] = await tx
          .select({
            id: table.id,
            version: table.version,
            status: table.status,
          })
          .from(table)
          .where(
            prior
              ? eq(table.id, prior.entityId)
              : eq(table.slug, record.data.slug),
          )
          .for("update");
        if (prior && !current) throw new Error("seed-target-missing");
        if (
          record.kind !== "company" &&
          record.evidence.usageBasis === "licensed"
        ) {
          if (!current) throw new Error("repository-import-required");
          const [derived] = await tx
            .select()
            .from(derivedRecords)
            .where(
              and(
                eq(derivedRecords.entityId, current.id),
                eq(derivedRecords.entityType, record.kind),
              ),
            );
          if (
            !derived ||
            derived.sourceRepo !== record.data.sourceRepo ||
            derived.sourceCommit !== record.data.sourceCommit ||
            derived.license !== record.data.license ||
            derived.state !== "active"
          )
            throw new Error("repository-provenance-conflict");
          // Editorial approval may classify a record, but cannot replace
          // repository-owned facts while retaining that repository's provenance.
          const [stored] =
            record.kind === "listing"
              ? await tx
                  .select()
                  .from(listings)
                  .where(eq(listings.id, current.id))
              : await tx
                  .select()
                  .from(questions)
                  .where(eq(questions.id, current.id));
          const fields =
            record.kind === "listing"
              ? [
                  "title",
                  "description",
                  "url",
                  "type",
                  "contentMode",
                  "sourceRepo",
                  "sourceCommit",
                  "license",
                  "attribution",
                ]
              : [
                  "title",
                  "body",
                  "topicId",
                  "patternId",
                  "difficulty",
                  "externalUrl",
                  "source",
                  "sourceRepo",
                  "sourceCommit",
                  "license",
                  "attribution",
                  "listMemberships",
                ];
          if (
            !stored ||
            fields.some(
              (field) =>
                !isDeepStrictEqual(
                  (stored as Record<string, unknown>)[field],
                  (record.data as Record<string, unknown>)[field],
                ),
            ) ||
            stored.lastSynced?.toISOString() !== record.data.lastSynced ||
            record.evidence.sourceUrl !== record.data.attribution.sourceUrl
          )
            throw new Error("repository-content-mismatch");
        }

        if (prior?.contentHash === hash && current?.status === "approved") {
          result.unchanged++;
          continue;
        }
        const idempotencyKey = `firecrawl:${digest(`${record.evidence.sourceUrl}:${hash}:${current?.version ?? 0}`)}`;
        const base = {
          actorId,
          idempotencyKey,
          reason: record.evidence.reason,
          ...(current ? { id: current.id, version: current.version } : {}),
        };
        let id: string;
        if (record.kind === "listing") {
          if (current) {
            const [owned] = await tx
              .select({ url: listings.url, sourceRepo: listings.sourceRepo })
              .from(listings)
              .where(eq(listings.id, current.id));
            if (
              !owned ||
              owned.url !== record.data.url ||
              owned.sourceRepo !== record.data.sourceRepo
            )
              throw new Error("seed-source-identity-conflict");
          }
          const written = await writeListing(tx as unknown as DB, {
            ...base,
            action: current ? "update" : "create",
            status: "approved",
            data: record.data,
          });
          id = written.id;
          if (!current)
            await writeListing(tx as unknown as DB, {
              ...base,
              idempotencyKey: `${idempotencyKey}:approve`,
              action: "update",
              id,
              version: written.version,
              status: "approved",
              data: record.data,
            });
        } else {
          if (current && !prior && record.kind === "company") {
            const [owned] = await tx
              .select({ name: companies.name })
              .from(companies)
              .where(eq(companies.id, current.id));
            if (owned?.name !== record.data.name)
              throw new Error("seed-source-identity-conflict");
          }
          if (current && record.kind === "question") {
            const [owned] = await tx
              .select({
                url: questions.externalUrl,
                sourceRepo: questions.sourceRepo,
              })
              .from(questions)
              .where(eq(questions.id, current.id));
            if (
              owned?.url !== record.data.externalUrl ||
              owned.sourceRepo !== record.data.sourceRepo
            )
              throw new Error("seed-source-identity-conflict");
          }
          let companyReferences:
            | { companyId: string; directAnswer: string; sortOrder: number }[]
            | undefined;
          if (
            record.kind === "question" &&
            record.companyReferences !== undefined
          ) {
            companyReferences = [];
            for (const [
              sortOrder,
              reference,
            ] of record.companyReferences.entries()) {
              const [company] = await tx
                .select({ id: companies.id })
                .from(companies)
                .where(eq(companies.slug, reference.companySlug));
              if (!company) throw new Error("seed-company-reference-missing");
              companyReferences.push({
                companyId: company.id,
                directAnswer: reference.directAnswer,
                sortOrder,
              });
            }
          }
          const written = await writeEditorial(tx as unknown as DB, {
            ...(companyReferences === undefined ? {} : { companyReferences }),
            ...base,
            ...(record.kind === "company"
              ? {
                  policyEvidence: companyFromFacts(
                    record.evidence.sourceFacts.process,
                    policyRegister,
                    actorId,
                  ).policyEvidence,
                }
              : {}),
            action: current ? "update" : "create",
            aggregate: record.kind,
            data: { ...record.data, status: "approved" },
          });
          id = written.id;
        }
        await tx.insert(seedEvidence).values({
          runId: run.id,
          sourceUrl: recordUrl(record),
          entityKind: record.kind,
          entityId: id,
          contentHash: hash,
          evidence: record.evidence,
          createdAt: now,
        });
        if (current) result.updated++;
        else result.inserted++;
      }
      await tx
        .update(ingestionRuns)
        .set({
          status: "succeeded",
          finishedAt: now,
          insertedCount: result.inserted,
          updatedCount: result.updated,
          unchangedCount: result.unchanged,
        })
        .where(
          and(
            eq(ingestionRuns.id, run.id),
            eq(ingestionRuns.status, "running"),
          ),
        );
      if (options.dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return result;
}
