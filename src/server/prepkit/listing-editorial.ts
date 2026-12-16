import "server-only";

import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";

import {
  type ListingEditorial,
  canonicalEditorialJson,
  editorialSearchText,
  listingEditorial,
} from "@/lib/prepkit/listing-editorial";
import type { DB } from "@/server/db/client";
import {
  licenses,
  listingAuditEvents,
  listings,
  memberRoles,
  sourceRepositories,
} from "@/server/db/schema";
import { ListingError, linkOnlyListing } from "./listings";

export type ListingEditorialWrite = {
  actorId: string;
  listingId: string;
  version: number;
  idempotencyKey: string;
  reason: string;
  /** `null` removes the editorial. */
  editorial: ListingEditorial | null;
};

export function editorialHash(editorial: ListingEditorial) {
  return createHash("sha256")
    .update(canonicalEditorialJson(editorial))
    .digest("hex");
}

/**
 * Prompt 60: the only writer of `prepkit_listings.editorial`. An admin may set
 * editorial on a listing whose source permits derived summaries and whose
 * current attribution content hash is the one the editorial was reviewed
 * against. Link-only, blocked and non-embeddable sources are refused. The
 * write is versioned, idempotent per actor key, and appends a listing audit
 * event without changing the listing's lifecycle status.
 */
export async function writeListingEditorial(
  database: DB,
  rawInput: ListingEditorialWrite,
) {
  let input = rawInput;
  if (input.editorial !== null) {
    const parsed = listingEditorial.safeParse(input.editorial);
    if (!parsed.success) throw new ListingError("BAD_REQUEST");
    input = { ...input, editorial: parsed.data };
  }
  if (
    !/^[0-9a-f-]{36}$/i.test(input.listingId) ||
    input.reason.trim().length < 3 ||
    input.idempotencyKey.length < 8
  )
    throw new ListingError("BAD_REQUEST");
  const key = createHash("sha256").update(input.idempotencyKey).digest("hex");
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({
        listingId: input.listingId,
        version: input.version,
        reason: input.reason,
        editorial: input.editorial ? editorialHash(input.editorial) : null,
      }),
    )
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
        return { id: prior.listingId, version: prior.version, replay: true };
      }
      const [current] = await tx
        .select()
        .from(listings)
        .where(eq(listings.id, input.listingId))
        .for("update");
      if (!current) throw new ListingError("NOT_FOUND");
      if (current.version !== input.version) throw new ListingError("CONFLICT");
      if (input.editorial) {
        const [source] = current.sourceRepo
          ? await tx
              .select({
                classification: sourceRepositories.classification,
                licenseId: sourceRepositories.licenseId,
              })
              .from(sourceRepositories)
              .where(eq(sourceRepositories.id, current.sourceRepo))
              .for("share")
          : [];
        const [license] = current.license
          ? await tx
              .select({ embeddable: licenses.embeddable })
              .from(licenses)
              .where(eq(licenses.id, current.license))
              .for("share")
          : [];
        if (
          current.status === "retired" ||
          !source ||
          !license?.embeddable ||
          source.licenseId !== current.license ||
          !["EMBED_WITH_ATTRIBUTION", "SHARE_ALIKE_SECTION"].includes(
            source.classification,
          ) ||
          linkOnlyListing(current, source.classification) ||
          current.attribution.contentHash !== input.editorial.sourceContentHash
        )
          throw new ListingError("BAD_REQUEST");
      }
      const version = current.version + 1;
      await tx
        .update(listings)
        .set({
          editorial: input.editorial,
          editorialSearch: editorialSearchText(input.editorial),
          version,
          updatedAt: new Date(),
        })
        .where(eq(listings.id, current.id));
      await tx.insert(listingAuditEvents).values({
        listingId: current.id,
        actorUserId: input.actorId,
        idempotencyKey: key,
        requestHash,
        reason: input.reason,
        fromStatus: current.status,
        toStatus: current.status,
        version,
      });
      return { id: current.id, version, replay: false };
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
