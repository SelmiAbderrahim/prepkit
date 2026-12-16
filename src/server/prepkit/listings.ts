import "server-only";

import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

import {
  type ListingData,
  type ListingStatus,
  canTransitionListing,
  listingData,
} from "@/lib/prepkit/listings";
import type { DB } from "@/server/db/client";
import {
  categories,
  difficultyLevels,
  languages,
  licenses,
  listingAuditEvents,
  listingCategories,
  listingLanguages,
  listingRoles,
  listingTags,
  listings,
  memberRoles,
  roles,
  sourceRepositories,
  topics,
} from "@/server/db/schema";
import { isLinkOnly } from "@/server/prepkit/company-questions";

export type ListingTransaction = Parameters<
  Parameters<DB["transaction"]>[0]
>[0];
export class ListingError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT",
  ) {
    super(code);
  }
}
export type ListingWrite = {
  action: "create" | "update" | "retire";
  actorId: string;
  idempotencyKey: string;
  reason: string;
  id?: string;
  version?: number;
  status?: ListingStatus;
  data?: ListingData;
};

async function validateRegistry(tx: ListingTransaction, data: ListingData) {
  if (data.sourceRepo === null || data.license === null) {
    const urls = [data.url, data.attribution.sourceUrl];
    if (
      urls.some(
        (url) =>
          /(^|\.)(roadmap\.sh|neetcode\.io)$/.test(new URL(url).hostname) ||
          /github\.com\/kamranahmedse\/developer-roadmap/i.test(url),
      )
    )
      throw new ListingError("BAD_REQUEST");
  } else {
    const [source] = await tx
      .select()
      .from(sourceRepositories)
      .where(eq(sourceRepositories.id, data.sourceRepo))
      .for("share");
    const [license] = await tx
      .select()
      .from(licenses)
      .where(eq(licenses.id, data.license))
      .for("share");
    if (
      !source ||
      !license ||
      source.licenseId !== data.license ||
      source.classification === "UNVERIFIED_BLOCKED"
    )
      throw new ListingError("BAD_REQUEST");
    const target = new URL(data.url);
    const restrictedHost =
      /(^|\.)(roadmap\.sh|neetcode\.io)$/.test(target.hostname) ||
      (target.hostname === "github.com" &&
        /^\/kamranahmedse\/developer-roadmap(?:\/|$)/i.test(target.pathname));
    const linkOnly = source.classification === "LINK_ONLY" || restrictedHost;
    if (
      linkOnly &&
      (data.contentMode !== "original" ||
        data.description.length > 500 ||
        data.attribution.acquisitionMethod !== "manual")
    )
      throw new ListingError("BAD_REQUEST");
    if (
      data.contentMode === "derived" &&
      (!license.embeddable ||
        data.attribution.acquisitionMethod === "manual" ||
        (license.shareAlike && data.attribution.section !== "share-alike"))
    )
      throw new ListingError("BAD_REQUEST");
    // This source's allowed factual fields exclude descriptions and question bodies.
    if (
      source.id === "neetcode-150-blind-75" &&
      data.contentMode !== "original"
    )
      throw new ListingError("BAD_REQUEST");
  }
  // Fail validation before relying on FK errors (which must never leak SQL).
  for (const [table, values] of [
    [categories, data.categories],
    [topics, data.tags],
    [roles, data.roles],
    [languages, data.languages],
    [difficultyLevels, [data.difficulty]],
  ] as const) {
    for (const id of values) {
      const [row] = await tx
        .select({ id: table.id })
        .from(table)
        .where(eq(table.id, id))
        .limit(1);
      if (!row) throw new ListingError("BAD_REQUEST");
    }
  }
}

/**
 * Transaction-aware listing entry point for the submission aggregate. The
 * caller owns and locks the submission row, so listing creation and the
 * submission's approved/link state commit together. A moderator may use this
 * path only for a reviewed submission; the public listing router remains
 * admin-only.
 */
export async function createListingFromSubmission(
  tx: ListingTransaction,
  input: {
    actorId: string;
    submissionId: string;
    submittedBy: string | null;
    reason: string;
    data: ListingData;
  },
): Promise<{ id: string; version: number; status: "approved" }> {
  const parsed = listingData.safeParse(input.data);
  if (!parsed.success) throw new ListingError("BAD_REQUEST");
  const [actor] = await tx
    .select({ role: memberRoles.role })
    .from(memberRoles)
    .where(eq(memberRoles.userId, input.actorId))
    .for("share");
  if (actor?.role !== "moderator" && actor?.role !== "admin") {
    throw new ListingError("FORBIDDEN");
  }
  await validateRegistry(tx, parsed.data);
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({ submissionId: input.submissionId, data: parsed.data }),
    )
    .digest("hex");
  const createKey = createHash("sha256")
    .update(`submission:${input.submissionId}:create`)
    .digest("hex");
  const approveKey = createHash("sha256")
    .update(`submission:${input.submissionId}:approve`)
    .digest("hex");
  const values = {
    slug: parsed.data.slug,
    title: parsed.data.title,
    description: parsed.data.description,
    publisher: parsed.data.publisher ?? null,
    url: parsed.data.url,
    type: parsed.data.type,
    difficulty: parsed.data.difficulty,
    priceModel: parsed.data.priceModel,
    priceMinor: parsed.data.priceMinor,
    currency: parsed.data.currency,
    featured: parsed.data.featured,
    sponsored: parsed.data.sponsored,
    disclosure: parsed.data.disclosure,
    // A submission never carries a promotion end date; an admin adds one in
    // the editor (prompt 39), where `listingEditorData` requires it.
    promotionEndsAt: null,
    sourceRepo: parsed.data.sourceRepo,
    sourceCommit: parsed.data.sourceCommit,
    license: parsed.data.license,
    lastSynced: parsed.data.lastSynced
      ? new Date(parsed.data.lastSynced)
      : null,
    contentMode: parsed.data.contentMode,
    attribution: parsed.data.attribution,
    submittedBy: input.submittedBy,
    status: "pending" as const,
    version: 1,
  };
  const [listing] = await tx
    .insert(listings)
    .values(values)
    .returning({ id: listings.id });
  if (!listing) throw new ListingError("CONFLICT");
  if (parsed.data.categories.length) {
    await tx.insert(listingCategories).values(
      parsed.data.categories.map((categoryId) => ({
        listingId: listing.id,
        categoryId,
      })),
    );
  }
  if (parsed.data.tags.length) {
    await tx
      .insert(listingTags)
      .values(
        parsed.data.tags.map((topicId) => ({ listingId: listing.id, topicId })),
      );
  }
  if (parsed.data.roles.length) {
    await tx
      .insert(listingRoles)
      .values(
        parsed.data.roles.map((roleId) => ({ listingId: listing.id, roleId })),
      );
  }
  if (parsed.data.languages.length) {
    await tx.insert(listingLanguages).values(
      parsed.data.languages.map((languageId) => ({
        listingId: listing.id,
        languageId,
      })),
    );
  }
  await tx.insert(listingAuditEvents).values([
    {
      listingId: listing.id,
      actorUserId: input.actorId,
      idempotencyKey: createKey,
      requestHash,
      reason: input.reason,
      fromStatus: null,
      toStatus: "pending",
      version: 1,
    },
    {
      listingId: listing.id,
      actorUserId: input.actorId,
      idempotencyKey: approveKey,
      requestHash,
      reason: input.reason,
      fromStatus: "pending",
      toStatus: "approved",
      version: 2,
    },
  ]);
  await tx
    .update(listings)
    .set({ status: "approved", version: 2, updatedAt: new Date() })
    .where(eq(listings.id, listing.id));
  return { id: listing.id, version: 2, status: "approved" };
}

/** Attribution is a flat object; compare it independent of key order. */
function sortedEntries(value: object) {
  return JSON.stringify(
    Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
  );
}

/**
 * Prompt 39: an ingested listing (derived content, a pinned source commit,
 * or a repository/Firecrawl acquisition) keeps its source, license and
 * attribution. Editors may change only the editorial fields.
 */
export function sameIngestedProvenance(
  current: Pick<
    typeof listings.$inferSelect,
    | "contentMode"
    | "sourceCommit"
    | "sourceRepo"
    | "license"
    | "lastSynced"
    | "attribution"
  >,
  data: ListingData,
) {
  const ingested =
    current.contentMode === "derived" ||
    current.sourceCommit !== null ||
    ["git", "github-api", "firecrawl"].includes(
      current.attribution.acquisitionMethod,
    );
  if (!ingested) return true;
  return (
    current.sourceRepo === data.sourceRepo &&
    current.sourceCommit === data.sourceCommit &&
    current.license === data.license &&
    current.contentMode === data.contentMode &&
    (current.lastSynced?.getTime() ?? null) ===
      (data.lastSynced ? new Date(data.lastSynced).getTime() : null) &&
    sortedEntries(current.attribution) === sortedEntries(data.attribution)
  );
}

/** Link-only listing: LINK_ONLY source, or a restricted URL or attribution source. */
export function linkOnlyListing(
  row: { url: string; attribution: { sourceUrl: string } },
  classification: string | null,
) {
  return (
    isLinkOnly(row.url, classification) ||
    isLinkOnly(row.attribution.sourceUrl, null)
  );
}

const sortedIds = (values: string[]) => JSON.stringify([...values].sort());

/**
 * Prompt 39: an existing link-only listing (LINK_ONLY source or restricted
 * host) may change only its title, URL and lifecycle status. Every other
 * field, the provenance and all four taxonomy joins must match the locked
 * row, and the result must stay link-only, so changing the source or URL
 * cannot lift the restriction.
 */
export async function linkOnlyListingUpdateAllowed(
  tx: ListingTransaction,
  current: typeof listings.$inferSelect,
  data: ListingData,
) {
  const [source] = current.sourceRepo
    ? await tx
        .select({ classification: sourceRepositories.classification })
        .from(sourceRepositories)
        .where(eq(sourceRepositories.id, current.sourceRepo))
        .for("share")
    : [];
  const classification = source?.classification ?? null;
  if (!linkOnlyListing(current, classification)) return true;
  if (!linkOnlyListing(data, classification)) return false;
  const promotionEndsAt = (value: Date | string | null) =>
    value === null ? null : new Date(value).getTime();
  const lastSynced = promotionEndsAt;
  if (
    current.slug !== data.slug ||
    current.description !== data.description ||
    (data.publisher !== undefined && current.publisher !== data.publisher) ||
    current.type !== data.type ||
    current.difficulty !== data.difficulty ||
    current.priceModel !== data.priceModel ||
    current.priceMinor !== data.priceMinor ||
    current.currency !== data.currency ||
    current.featured !== data.featured ||
    current.sponsored !== data.sponsored ||
    current.disclosure !== data.disclosure ||
    promotionEndsAt(current.promotionEndsAt) !==
      promotionEndsAt(data.promotionEndsAt) ||
    current.sourceRepo !== data.sourceRepo ||
    current.sourceCommit !== data.sourceCommit ||
    current.license !== data.license ||
    lastSynced(current.lastSynced) !== lastSynced(data.lastSynced) ||
    current.contentMode !== data.contentMode ||
    sortedEntries(current.attribution) !== sortedEntries(data.attribution)
  )
    return false;
  const joins = [
    [listingCategories, listingCategories.categoryId, data.categories],
    [listingTags, listingTags.topicId, data.tags],
    [listingRoles, listingRoles.roleId, data.roles],
    [listingLanguages, listingLanguages.languageId, data.languages],
  ] as const;
  for (const [table, column, incoming] of joins) {
    const rows = await tx
      .select({ id: column })
      .from(table)
      .where(eq(table.listingId, current.id));
    if (sortedIds(rows.map((row) => row.id)) !== sortedIds(incoming))
      return false;
  }
  return true;
}

/** Global editorial aggregate, not member-owned data. Recheck the actor's admin
 * role under a lock, load the supplied target under a lock, and preserve its
 * submitter. No caller can assign or overwrite another member's identity. */
export async function writeListing(database: DB, rawInput: ListingWrite) {
  let input = rawInput;
  if (input.data) {
    const parsed = listingData.safeParse(input.data);
    if (!parsed.success) throw new ListingError("BAD_REQUEST");
    input = { ...input, data: parsed.data };
  }
  const key = createHash("sha256").update(input.idempotencyKey).digest("hex");
  const requestHash = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  try {
    return await database.transaction(async (tx) => {
      const [actor] = await tx
        .select()
        .from(memberRoles)
        .where(eq(memberRoles.userId, input.actorId))
        .for("share");
      if (actor?.role !== "admin") throw new ListingError("FORBIDDEN");
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`listing:${input.actorId}:${key}`}))`,
      );
      const [prior] = await tx
        .select()
        .from(listingAuditEvents)
        .where(
          and(
            eq(listingAuditEvents.actorUserId, input.actorId),
            eq(listingAuditEvents.idempotencyKey, key),
          ),
        );
      if (prior) {
        if (prior.requestHash !== requestHash)
          throw new ListingError("CONFLICT");
        return {
          id: prior.listingId,
          version: prior.version,
          status: prior.toStatus as ListingStatus,
        };
      }
      const [current] = input.id
        ? await tx
            .select()
            .from(listings)
            .where(eq(listings.id, input.id))
            .for("update")
        : [];
      if (input.action !== "create" && !current)
        throw new ListingError("NOT_FOUND");
      if (current && current.version !== input.version)
        throw new ListingError("CONFLICT");
      const status =
        input.action === "create"
          ? "pending"
          : input.action === "retire"
            ? "retired"
            : input.status;
      if (!status || (current && !canTransitionListing(current.status, status)))
        throw new ListingError("BAD_REQUEST");
      const data = input.data;
      if (data) {
        if (current && current.slug !== data.slug)
          throw new ListingError("BAD_REQUEST");
        if (current && !sameIngestedProvenance(current, data))
          throw new ListingError("BAD_REQUEST");
        if (current && !(await linkOnlyListingUpdateAllowed(tx, current, data)))
          throw new ListingError("BAD_REQUEST");
        await validateRegistry(tx, data);
      }
      if (input.action !== "retire" && !data)
        throw new ListingError("BAD_REQUEST");
      const version = (current?.version ?? 0) + 1;
      const values = data
        ? {
            slug: data.slug,
            title: data.title,
            description: data.description,
            ...(data.publisher !== undefined
              ? { publisher: data.publisher }
              : {}),
            url: data.url,
            type: data.type,
            difficulty: data.difficulty,
            priceModel: data.priceModel,
            priceMinor: data.priceMinor,
            currency: data.currency,
            featured: data.featured,
            sponsored: data.sponsored,
            disclosure: data.disclosure,
            promotionEndsAt: data.promotionEndsAt
              ? new Date(data.promotionEndsAt)
              : null,
            sourceRepo: data.sourceRepo,
            sourceCommit: data.sourceCommit,
            license: data.license,
            lastSynced: data.lastSynced ? new Date(data.lastSynced) : null,
            contentMode: data.contentMode,
            attribution: data.attribution,
          }
        : undefined;
      const [written] = current
        ? await tx
            .update(listings)
            .set({ ...values, status, version, updatedAt: new Date() })
            .where(eq(listings.id, current.id))
            .returning({ id: listings.id })
        : await tx
            .insert(listings)
            .values({
              ...(values as NonNullable<typeof values>),
              status,
              version,
              submittedBy: input.actorId,
            })
            .returning({ id: listings.id });
      if (!written) throw new ListingError("CONFLICT");
      if (data) {
        await tx
          .delete(listingCategories)
          .where(eq(listingCategories.listingId, written.id));
        await tx
          .delete(listingTags)
          .where(eq(listingTags.listingId, written.id));
        await tx
          .delete(listingRoles)
          .where(eq(listingRoles.listingId, written.id));
        await tx
          .delete(listingLanguages)
          .where(eq(listingLanguages.listingId, written.id));
        if (data.categories.length)
          await tx.insert(listingCategories).values(
            data.categories.map((categoryId) => ({
              listingId: written.id,
              categoryId,
            })),
          );
        if (data.tags.length)
          await tx
            .insert(listingTags)
            .values(
              data.tags.map((topicId) => ({ listingId: written.id, topicId })),
            );
        if (data.roles.length)
          await tx
            .insert(listingRoles)
            .values(
              data.roles.map((roleId) => ({ listingId: written.id, roleId })),
            );
        if (data.languages.length)
          await tx.insert(listingLanguages).values(
            data.languages.map((languageId) => ({
              listingId: written.id,
              languageId,
            })),
          );
      }
      await tx.insert(listingAuditEvents).values({
        listingId: written.id,
        actorUserId: input.actorId,
        idempotencyKey: key,
        requestHash,
        reason: input.reason,
        fromStatus: current?.status ?? null,
        toStatus: status,
        version,
      });
      return { id: written.id, version, status };
    });
  } catch (error) {
    if (error instanceof ListingError) throw error;
    const code =
      (error as { code?: string; cause?: { code?: string } }).cause?.code ??
      (error as { code?: string }).code;
    if (code === "23505" || code === "40001" || code === "40P01")
      throw new ListingError("CONFLICT");
    if (code === "23514" || code === "23503")
      throw new ListingError("BAD_REQUEST");
    throw error;
  }
}
