/** @vitest-environment node */
import { execFileSync } from "node:child_process";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import policyRegister from "../../../data/prepkit-seed/ai-policy-register.json";
import {
  type ApprovedRecord,
  approvedRecord,
  importSeed,
} from "../../../scripts/prepkit-seed/import";
import { companyFromFacts } from "../../../scripts/prepkit-seed/policy";
import { digest } from "../../../scripts/prepkit-seed/seed-evidence";
import { questionData } from "../../lib/prepkit/companies";
import { applyTestSchema } from "../../test/db-schema";
import * as schema from "../db/schema";
import { writeEditorial } from "../prepkit/company-questions";
import { writeListing } from "../prepkit/listings";

const databaseUrl = process.env.TEST_DATABASE_URL;
const actorId = "22000000-0000-4000-8000-000000000001";
const now = new Date("2026-09-26T12:00:00.000Z");
const url = "https://example.com/resources/interview";
let sql: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;
let listingRecord: ApprovedRecord;
let companyRecord: ApprovedRecord;

beforeAll(async () => {
  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for Firecrawl seed integration tests",
    );
  }
  sql = postgres(databaseUrl, { prepare: false, max: 2, onnotice: () => {} });
  await applyTestSchema(sql);
  execFileSync(process.execPath, ["scripts/seed-prepkit-registries.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  db = drizzle(sql, { schema });
  await db.insert(schema.users).values({
    id: actorId,
    name: "Seed test admin",
    email: "seed-prompt22@example.invalid",
    emailVerified: true,
  });
  await db
    .insert(schema.memberRoles)
    .values({ userId: actorId, role: "admin" });
  await db
    .insert(schema.questionPatterns)
    .values({
      id: "two-pointers",
      slug: "two-pointers",
      nameKey: "prepkit.questionPatterns.twoPointers",
      sortOrder: 10,
      publishedAt: now,
    })
    // The registry seed also creates the base patterns (content depth, 2026-12-09).
    .onConflictDoNothing();

  const fields = {
    title: "Synthetic Interview Resource",
    canonicalUrl: url,
    publisher: "Fixture Publisher",
    type: "resource" as const,
    priceTier: "free" as const,
    language: "English",
    format: "article",
    publishedAt: "2026-01-01",
    updatedAt: "2026-09-01",
    availability: "available" as const,
  };
  const reviewed = (reason: string, page: string) => ({
    fetchedAt: now.toISOString(),
    acquisitionMethod: "firecrawl-scrape",
    usageBasis: "fact",
    reviewedAt: now.toISOString(),
    reason,
    launchPages: [page],
    linkCheckedAt: now.toISOString(),
    linkStatus: "healthy",
  });
  const contentHash = digest(JSON.stringify(fields));
  listingRecord = approvedRecord.parse({
    kind: "listing",
    data: {
      slug: "synthetic-interview-resource",
      title: fields.title,
      description:
        "Synthetic Interview Resource is a resource published by Fixture Publisher. Access is free.",
      url,
      type: "resource",
      priceModel: "free",
      priceMinor: null,
      currency: null,
      featured: false,
      sponsored: false,
      disclosure: null,
      sourceRepo: null,
      sourceCommit: null,
      license: null,
      lastSynced: now.toISOString(),
      contentMode: "original",
      difficulty: "easy",
      categories: ["algorithms"],
      tags: ["arrays"],
      roles: ["software-engineer"],
      languages: ["javascript"],
      attribution: {
        sourceUrl: url,
        party: fields.publisher,
        notice: "",
        licenseSnapshotHash: null,
        acquisitionMethod: "firecrawl",
        contentHash,
        modificationNote:
          "PrepKit wrote this description from factual metadata.",
        section: "directory",
      },
    },
    evidence: {
      ...reviewed("Synthetic database integration evidence", "best-coding"),
      sourceUrl: url,
      contentHash,
      sourceFacts: fields,
    },
  });

  const companyFields = {
    company: "Fixture Company",
    sourceUrl: "https://example.com/resources/hiring",
    observedAt: now.toISOString(),
    rounds: [{ name: "Screen", format: "video", durationMinutes: null }],
  };
  const mapped = companyFromFacts(companyFields, policyRegister, actorId);
  companyRecord = approvedRecord.parse({
    kind: "company",
    data: mapped.data,
    evidence: {
      ...reviewed(
        "Synthetic company integration evidence",
        "company-fixture-company",
      ),
      sourceUrl: companyFields.sourceUrl,
      contentHash: digest(JSON.stringify(mapped.evidence)),
      sourceFacts: mapped.evidence,
    },
  });
}, 30_000);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

describe.sequential("prompt 21 transactional Firecrawl seed import", () => {
  it("uses domain services, records a firecrawl run, and is unchanged on replay", async () => {
    const first = await importSeed(db, actorId, [listingRecord], { now });
    const second = await importSeed(db, actorId, [listingRecord], { now });
    expect(first).toMatchObject({ inserted: 1, updated: 0, unchanged: 0 });
    expect(second).toMatchObject({ inserted: 0, updated: 0, unchanged: 1 });

    const runs = await db
      .select()
      .from(schema.ingestionRuns)
      .where(eq(schema.ingestionRuns.source, "firecrawl"));
    expect(runs).toHaveLength(2);
    expect(runs.every((run) => run.status === "succeeded")).toBe(true);
    expect(await db.select().from(schema.seedEvidence)).toHaveLength(1);
    expect(await db.select().from(schema.listingAuditEvents)).not.toHaveLength(
      0,
    );
  });

  it("rolls back every write and ingestion run when a later record fails", async () => {
    const broken = structuredClone(listingRecord);
    if (broken.kind !== "listing") throw new Error("fixture-kind");
    broken.data.slug = "broken-taxonomy-record";
    broken.data.title = "Broken taxonomy record";
    broken.data.url = "https://example.com/resources/broken";
    broken.data.categories = ["missing-category"];
    broken.evidence.sourceUrl = broken.data.url;
    broken.evidence.sourceFacts = {
      ...broken.evidence.sourceFacts,
      title: broken.data.title,
      canonicalUrl: broken.data.url,
    };
    broken.evidence.contentHash = digest(
      JSON.stringify(broken.evidence.sourceFacts),
    );
    broken.data.attribution.sourceUrl = broken.data.url;
    broken.data.attribution.contentHash = broken.evidence.contentHash;
    broken.data.description =
      "Broken taxonomy record is a resource published by Fixture Publisher. Access is free.";

    const beforeListings = await db.select().from(schema.listings);
    const beforeRuns = await db.select().from(schema.ingestionRuns);
    await expect(
      importSeed(db, actorId, [companyRecord, broken], { now }),
    ).rejects.toThrow();
    expect(await db.select().from(schema.listings)).toEqual(beforeListings);
    expect(await db.select().from(schema.ingestionRuns)).toEqual(beforeRuns);
    expect(await db.select().from(schema.companies)).toEqual([]);
  });

  it("imports process and undated AI-policy evidence as Unverified", async () => {
    const result = await importSeed(db, actorId, [companyRecord], { now });
    expect(result.inserted).toBe(1);
    const [company] = await db.select().from(schema.companies);
    expect(company).toMatchObject({
      name: "Fixture Company",
      allowsAI: "unknown",
      verificationStatus: "unverified",
    });
    expect(company?.interviewProcess).toEqual([
      expect.objectContaining({ name: "Screen", format: "video" }),
    ]);
  });

  it("rejects LINK-ONLY body acquisition and salary rows lacking reviewed dataset identity and period", async () => {
    const linkOnly = structuredClone(listingRecord);
    if (linkOnly.kind !== "listing") throw new Error("fixture-kind");
    linkOnly.data.url = "https://roadmap.sh/backend";
    linkOnly.evidence.sourceUrl = linkOnly.data.url;
    linkOnly.data.attribution.sourceUrl = linkOnly.data.url;
    await expect(importSeed(db, actorId, [linkOnly], { now })).rejects.toThrow(
      "unapproved-seed-url",
    );
    if (listingRecord.kind !== "listing") throw new Error("fixture-kind");
    await expect(
      writeListing(db, {
        action: "create",
        actorId,
        idempotencyKey: "prompt22-link-only-service",
        reason: "Exercise the domain-service LINK-ONLY guard",
        status: "approved",
        data: {
          ...listingRecord.data,
          slug: "roadmap-link-only-body",
          url: "https://roadmap.sh/backend",
          attribution: {
            ...listingRecord.data.attribution,
            sourceUrl: "https://roadmap.sh/backend",
          },
        },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(() =>
      questionData.parse({
        slug: "copied-neetcode-question",
        title: "Copied question",
        body: "Copied body text",
        topicId: "arrays",
        patternId: "hash-map",
        difficulty: "easy",
        externalUrl: "https://neetcode.io/problems/example",
        source: "NeetCode",
        license: "LINK-ONLY",
        sourceRepo: "neetcode-io",
        sourceCommit: null,
        lastSynced: now.toISOString(),
        attribution:
          listingRecord.kind === "listing"
            ? listingRecord.data.attribution
            : null,
        listMemberships: ["neetcode_150"],
        status: "approved",
      }),
    ).toThrow("NeetCode is link-only");

    const salary = structuredClone(companyRecord);
    if (salary.kind !== "company") throw new Error("fixture-kind");
    salary.data.salaries = [
      {
        role: "Engineer",
        region: "US",
        currency: "USD",
        minMinor: 100,
        maxMinor: 200,
        sourceUrl: "https://example.com/resources/salary",
        sourcePublishedAt: "2026-01-01",
      },
    ];
    await expect(importSeed(db, actorId, [salary], { now })).rejects.toThrow(
      "company-evidence-mismatch",
    );
  });

  it("writes reviewed question-company references through the editorial service", async () => {
    const [company] = await db.select().from(schema.companies);
    if (!company || listingRecord.kind !== "listing")
      throw new Error("fixture-kind");
    const question = questionData.parse({
      slug: "prompt-22-related-question",
      title: "Synthetic related question",
      body: null,
      topicId: "arrays",
      patternId: "two-pointers",
      difficulty: "easy",
      externalUrl: "https://leetcode.com/problems/two-sum/",
      source: "Synthetic repository fixture",
      license: "mit",
      sourceRepo: "tech-interview-handbook",
      sourceCommit: "a".repeat(40),
      lastSynced: now.toISOString(),
      attribution: {
        ...listingRecord.data.attribution,
        sourceUrl: "https://github.com/yangshun/tech-interview-handbook",
        acquisitionMethod: "github-api",
      },
      listMemberships: [],
      status: "approved",
    });
    const result = await writeEditorial(db, {
      aggregate: "question",
      action: "create",
      actorId,
      idempotencyKey: "prompt22-question-reference",
      reason: "Exercise reviewed company references",
      data: question,
      companyReferences: [
        {
          companyId: company.id,
          directAnswer: "Synthetic direct answer.",
          sortOrder: 0,
        },
      ],
    });
    expect(result.replayed).toBe(false);
    expect(await db.select().from(schema.companyQuestions)).toEqual([
      expect.objectContaining({
        companyId: company.id,
        questionId: result.id,
        directAnswer: "Synthetic direct answer.",
      }),
    ]);

    const questionsBeforeMissingReference = await db
      .select()
      .from(schema.questions);
    await expect(
      writeEditorial(db, {
        aggregate: "question",
        action: "create",
        actorId,
        idempotencyKey: "prompt22-missing-company-reference",
        reason: "Exercise the missing company-reference guard",
        data: { ...question, slug: "prompt-22-missing-company-reference" },
        companyReferences: [
          {
            companyId: "22000000-0000-4000-8000-000000000099",
            directAnswer: "Synthetic missing-company answer.",
            sortOrder: 0,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.select().from(schema.questions)).toEqual(
      questionsBeforeMissingReference,
    );
  });
});
