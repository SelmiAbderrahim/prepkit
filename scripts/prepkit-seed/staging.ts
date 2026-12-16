import { z } from "zod";
import { isPermanentlyLinkOnly } from "../../src/lib/prepkit/ingestion";
import { canonicalUrl, digest, facts } from "./seed-evidence";

export const candidate = z
  .object({
    sourceUrl: z.string().url(),
    fetchedAt: z.string().datetime(),
    acquisitionMethod: z.enum([
      "firecrawl-search",
      "firecrawl-map",
      "firecrawl-scrape",
      "firecrawl-batch",
      "firecrawl-extract",
      "github-api",
    ]),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    usageBasis: z.enum(["fact", "link-only", "licensed", "public-domain"]),
    fields: facts,
    launchPages: z.array(z.string().min(1)).max(100),
    review: z
      .object({
        status: z.enum(["pending", "approved", "rejected"]),
        reason: z.string().max(500),
        reviewedAt: z.string().datetime().nullable(),
      })
      .strict(),
  })
  .strict();
export type Candidate = z.infer<typeof candidate>;
export function stage(
  raw: unknown,
  rawSourceUrl: string,
  method: Candidate["acquisitionMethod"],
  fetchedAt: string,
  launchPages: string[] = [],
): Candidate {
  const fields = facts.parse({
    publisher: null,
    type: null,
    priceTier: null,
    language: null,
    format: null,
    publishedAt: null,
    updatedAt: null,
    ...(raw as Record<string, unknown>),
  });
  fields.canonicalUrl = canonicalUrl(fields.canonicalUrl);
  const sourceUrl = canonicalUrl(rawSourceUrl);
  if (
    isPermanentlyLinkOnly({ url: sourceUrl }) ||
    isPermanentlyLinkOnly({ url: fields.canonicalUrl })
  )
    throw new Error("link-only-acquisition-refused");
  if (new URL(fields.canonicalUrl).hostname !== new URL(sourceUrl).hostname)
    throw new Error("cross-domain-canonical-review-required");
  return candidate.parse({
    sourceUrl,
    fetchedAt,
    acquisitionMethod: method,
    contentHash: digest(JSON.stringify(fields)),
    usageBasis: "fact",
    fields,
    launchPages,
    review: {
      status: "pending",
      reason: "editorial-review-required",
      reviewedAt: null,
    },
  });
}
/** Curation is eligibility, never automatic editorial approval. */
export function score(c: Candidate, now: Date) {
  const reasons: string[] = [];
  if (!c.launchPages.length) reasons.push("no-launch-relevance");
  if (c.fields.availability !== "available")
    reasons.push("availability-unverified");
  if (!c.fields.publisher) reasons.push("publisher-unverified");
  if (!c.fields.type || !c.fields.priceTier || !c.fields.language)
    reasons.push("metadata-incomplete");
  const age = now.getTime() - Date.parse(c.fetchedAt);
  if (age < 0 || age > 30 * 86400000) reasons.push("stale-evidence");
  return { score: 5 - reasons.length, eligible: reasons.length === 0, reasons };
}
export function originalDescription(c: Candidate): string {
  const f = c.fields;
  if (!f.publisher || !f.type || !f.priceTier)
    throw new Error("metadata-incomplete");
  // A fixed PrepKit sentence from verified categorical facts, never source prose.
  return `${f.title} is a ${f.type} published by ${f.publisher}. Access is ${f.priceTier}.`;
}
