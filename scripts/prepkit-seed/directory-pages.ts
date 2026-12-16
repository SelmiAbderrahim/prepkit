import { createHash } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  DIRECTORY_FAMILIES,
  type DirectoryFamily,
  countedOriginalQuestions,
  directoryEditorial,
  directoryGuardFailures,
  directoryPageFacet,
} from "../../src/lib/prepkit/directory-pages";
import { isPermanentlyLinkOnly } from "../../src/lib/prepkit/ingestion";
import type { DB } from "../../src/server/db/client";
import {
  directoryPages,
  editorialAuditEvents,
  originalQuestions,
} from "../../src/server/db/schema";
import {
  EditorialError,
  companyBySlug,
  questionBySlug,
} from "../../src/server/prepkit/company-questions";
import { listingBySlug } from "../../src/server/prepkit/listing-search";
import { ListingError } from "../../src/server/prepkit/listings";

/**
 * 3x prompt 14: the audited publication path for reviewed directory pages.
 *
 * `data/prepkit-seed/directory-pages.json` holds reviewed eight-locale page
 * editorial. Before any write, every page is re-read through the public
 * readers (approved listings, questions, roadmaps and companies only) and
 * checked with the same `directoryGuardFailures` the runtime uses. Any
 * failure aborts the whole run before a write. Each approval or revision
 * appends one `prepkit_editorial_audit_events` row (aggregate
 * `directory_page`) keyed by the page and its editorial hash, so a replay is
 * a no-op and a changed request under an old key is a conflict. Pages are
 * never approved by direct SQL edits; `dryRun` rolls the transaction back
 * after the report is built.
 */
export const DIRECTORY_PAGES_FILE = "data/prepkit-seed/directory-pages.json";
/** Stable service identity in the editorial audit aggregate; not a user. */
export const DIRECTORY_PAGE_ACTOR = "a3c1f0f2-5d0e-5b8e-9f61-1d4c3a14e014";

const page = z
  .object({
    family: z.enum(DIRECTORY_FAMILIES),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(80),
    candidateId: z.string().min(1).max(80),
    editorial: directoryEditorial,
  })
  .strict();
export const directoryPagesFile = z
  .object({
    version: z.literal(1),
    reviewedBy: z.string().min(1).max(120),
    pages: z.array(page).max(500),
  })
  .strict()
  .superRefine((value, ctx) => {
    const paths = new Set<string>();
    const answers = new Set<string>();
    for (const [index, entry] of value.pages.entries()) {
      const path = `${entry.family}:${entry.slug}`;
      if (paths.has(path))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pages", index],
          message: "duplicate-page",
        });
      paths.add(path);
      const answer = entry.editorial.copies.en?.answer ?? "";
      if (answers.has(answer))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pages", index],
          message: "duplicate-answer",
        });
      answers.add(answer);
      if (
        entry.editorial.related.some(
          (ref) => ref.family === entry.family && ref.slug === entry.slug,
        )
      )
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pages", index, "editorial", "related"],
          message: "self-related",
        });
    }
  });
export type DirectoryPagesFile = z.infer<typeof directoryPagesFile>;

class ImportAbort extends Error {}

/**
 * Node count of an approved roadmap, as the public reader's tree would count
 * it: nodes reachable from the root. A permanently
 * link-only source never counts, matching the reader.
 */
async function approvedRoadmapNodes(db: DB, slug: string) {
  const [row] = await db.execute<{
    nodes: number;
    source: string | null;
    found: boolean;
  }>(sql`
    with recursive tree as (
      select n.id from prepkit_roadmap_nodes n
      join prepkit_roadmaps r on r.id = n.roadmap_id
      where r.slug = ${slug} and r.status = 'approved' and n.parent_id is null
      union all
      select n.id from prepkit_roadmap_nodes n join tree on n.parent_id = tree.id
    )
    select (select count(*)::int from tree) as nodes,
           (select source_repo from prepkit_roadmaps
             where slug = ${slug} and status = 'approved') as source,
           exists(select 1 from prepkit_roadmaps
             where slug = ${slug} and status = 'approved') as found`);
  if (!row?.found) return null;
  if (row.source && isPermanentlyLinkOnly({ sourceId: row.source }))
    return null;
  return Number(row.nodes);
}
async function approvedOrNull<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    if (
      (error instanceof ListingError || error instanceof EditorialError) &&
      error.code === "NOT_FOUND"
    )
      return null;
    throw error;
  }
}
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value as Record<string, unknown>)
            .sort()
            .map((key) => [
              key,
              canonical((value as Record<string, unknown>)[key]),
            ]),
        )
      : value;
export const editorialHash = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");

/**
 * Approved PrepKit original questions by slug, read directly (like
 * `approvedRoadmapNodes`) so this CLI does not load the cached Next readers.
 * Same approved-only rule as `originalQuestionsBySlugs`.
 */
async function approvedOriginalQuestions(db: DB, slugs: readonly string[]) {
  if (!slugs.length) return [];
  return db
    .select({
      slug: originalQuestions.slug,
      topicId: originalQuestions.topicId,
      languageId: originalQuestions.languageId,
    })
    .from(originalQuestions)
    .where(
      and(
        inArray(originalQuestions.slug, [...new Set(slugs)]),
        eq(originalQuestions.status, "approved"),
      ),
    );
}

/** Re-reads one page's selection through the public readers. */
export async function directoryPageGuard(
  db: DB,
  family: DirectoryFamily,
  editorial: z.infer<typeof directoryEditorial>,
  slug?: string,
) {
  const missing: string[] = [];
  const listings = [];
  for (const slug of new Set(editorial.listingSlugs)) {
    const listing = await approvedOrNull(() => listingBySlug(db, slug));
    if (listing) listings.push(listing);
    else missing.push(`listing:${slug}`);
  }
  const questions = [];
  for (const slug of new Set(editorial.questionSlugs)) {
    const question = await approvedOrNull(() => questionBySlug(db, slug));
    if (question) questions.push(question);
    else missing.push(`question:${slug}`);
  }
  const roadmapNodes = editorial.roadmapSlug
    ? await approvedRoadmapNodes(db, editorial.roadmapSlug)
    : null;
  if (editorial.roadmapSlug && roadmapNodes === null)
    missing.push(`roadmap:${editorial.roadmapSlug}`);
  const company = editorial.companySlug
    ? await approvedOrNull(() =>
        companyBySlug(db, editorial.companySlug as string),
      )
    : null;
  if (editorial.companySlug && !company)
    missing.push(`company:${editorial.companySlug}`);
  // 2026-12-09 operator decision (see `countedOriginalQuestions`): selected
  // originals count on topic and language pages only, and only when they
  // match the page facet. A selected original that is not approved, or does
  // not match, is reported instead of silently ignored.
  const facet = slug ? directoryPageFacet(family, slug) : null;
  const selectedOriginals = editorial.originalQuestionSlugs ?? [];
  let originals: Array<{
    slug: string;
    topicId: string;
    languageId: string | null;
  }> = [];
  if (selectedOriginals.length) {
    if (family !== "topic" && family !== "language")
      missing.push(`original-question-family:${family}`);
    else {
      const found = await approvedOriginalQuestions(db, selectedOriginals);
      originals = countedOriginalQuestions(family, facet, found);
      const counted = new Set(originals.map((item) => item.slug));
      for (const value of selectedOriginals)
        if (!counted.has(value))
          missing.push(
            found.some((item) => item.slug === value)
              ? `original-question-facet:${value}`
              : `original-question:${value}`,
          );
    }
  }
  const failures = directoryGuardFailures(family, {
    listings: listings.map((item) => ({
      type: item.type,
      // Publisher of the linked work when recorded; else the attribution party.
      party: item.publisher ?? item.attribution.party,
    })),
    questionSlugs: questions.map((question) => question.slug),
    originalQuestions: originals,
    facet,
    roadmapNodes,
    company: company
      ? {
          processes: company.interviewProcess.length,
          relatedQuestionSlugs: company.relatedQuestions.map(
            (related) => related.slug,
          ),
        }
      : null,
  });
  return { missing, failures };
}

export type DirectoryImportReport = {
  dryRun: boolean;
  pages: Array<{
    family: DirectoryFamily;
    slug: string;
    action: "approve" | "revise" | "unchanged";
  }>;
  approved: number;
  revised: number;
  unchanged: number;
};

export async function importDirectoryPages(
  db: DB,
  raw: unknown,
  options: { dryRun: boolean; now?: Date },
): Promise<DirectoryImportReport> {
  const manifest = directoryPagesFile.parse(raw);
  const now = options.now ?? new Date();
  for (const entry of manifest.pages)
    if (Date.parse(entry.editorial.reviewedAt) > now.getTime())
      throw new Error(
        `directory-page-future-review:${entry.family}:${entry.slug}`,
      );
  // Every page passes the unchanged guard before anything is written.
  const problems: string[] = [];
  for (const entry of manifest.pages) {
    const { missing, failures } = await directoryPageGuard(
      db,
      entry.family,
      entry.editorial,
      entry.slug,
    );
    if (missing.length || failures.length)
      problems.push(
        `${entry.family}:${entry.slug}: ${[...missing, ...failures].join(", ")}`,
      );
  }
  if (problems.length)
    throw new Error(`directory-page-guard-failed\n${problems.join("\n")}`);
  const report: DirectoryImportReport = {
    dryRun: options.dryRun,
    pages: [],
    approved: 0,
    revised: 0,
    unchanged: 0,
  };
  try {
    await db.transaction(async (tx) => {
      for (const entry of manifest.pages) {
        const hash = editorialHash(entry.editorial);
        const [existing] = await tx
          .select()
          .from(directoryPages)
          .where(
            and(
              eq(directoryPages.family, entry.family),
              eq(directoryPages.slug, entry.slug),
            ),
          )
          .for("update");
        if (
          existing?.status === "approved" &&
          editorialHash(existing.editorial) === hash
        ) {
          report.pages.push({
            family: entry.family,
            slug: entry.slug,
            action: "unchanged",
          });
          report.unchanged++;
          continue;
        }
        // An approved answer elsewhere would make the runtime guard drop both.
        const others = await tx
          .select({ editorial: directoryPages.editorial })
          .from(directoryPages)
          .where(
            and(
              eq(directoryPages.status, "approved"),
              existing ? ne(directoryPages.id, existing.id) : undefined,
            ),
          );
        if (
          others.some(
            (row) =>
              row.editorial?.copies?.en?.answer ===
              entry.editorial.copies.en?.answer,
          )
        )
          throw new Error(
            `directory-page-duplicate-answer:${entry.family}:${entry.slug}`,
          );
        const action = existing ? "revise" : "approve";
        const [row] = existing
          ? await tx
              .update(directoryPages)
              .set({
                status: "approved",
                editorial: entry.editorial,
                updatedAt: now,
              })
              .where(eq(directoryPages.id, existing.id))
              .returning({ id: directoryPages.id })
          : await tx
              .insert(directoryPages)
              .values({
                family: entry.family,
                slug: entry.slug,
                status: "approved",
                editorial: entry.editorial,
                updatedAt: now,
              })
              .returning({ id: directoryPages.id });
        if (!row) throw new Error("directory-page-write-failed");
        const idempotencyKey = createHash("sha256")
          .update(`directory_page:${entry.family}:${entry.slug}:${hash}`)
          .digest("hex");
        const [prior] = await tx
          .select()
          .from(editorialAuditEvents)
          .where(
            and(
              eq(editorialAuditEvents.actorUserId, DIRECTORY_PAGE_ACTOR),
              eq(editorialAuditEvents.idempotencyKey, idempotencyKey),
            ),
          );
        if (prior && prior.requestHash !== hash)
          throw new Error("directory-page-audit-conflict");
        // A page restored to an earlier reviewed revision keeps its first
        // audit event for that revision; the status change itself is new.
        await tx.insert(editorialAuditEvents).values({
          actorUserId: DIRECTORY_PAGE_ACTOR,
          aggregate: "directory_page",
          entityId: row.id,
          action,
          reason: `${manifest.reviewedBy}: ${entry.candidateId} reviewed ${entry.editorial.reviewedAt}`,
          idempotencyKey: prior
            ? createHash("sha256")
                .update(`${idempotencyKey}:${now.toISOString()}`)
                .digest("hex")
            : idempotencyKey,
          requestHash: hash,
          verifiedAt: new Date(entry.editorial.reviewedAt),
        });
        report.pages.push({ family: entry.family, slug: entry.slug, action });
        if (action === "approve") report.approved++;
        else report.revised++;
      }
      if (options.dryRun) throw new ImportAbort();
    });
  } catch (error) {
    if (!(error instanceof ImportAbort)) throw error;
  }
  return report;
}
