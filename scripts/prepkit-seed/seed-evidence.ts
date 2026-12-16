import { createHash } from "node:crypto";
import { z } from "zod";
import { safePublicHttpsUrl } from "../../src/lib/prepkit/ingestion";

/** Shared contracts for the seed commands: link policy, hashes and the fact
 * fields a factual listing may carry. */
export function approvedPath(pathname: string, prefix: string, exact = false) {
  return (
    pathname === prefix ||
    (!exact &&
      pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`))
  );
}
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export class SeedError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
export function canonicalUrl(raw: string): string {
  const value = safePublicHttpsUrl(raw);
  if (!value) throw new SeedError("unsafe-url");
  const url = new URL(value);
  if (url.port && url.port !== "443") throw new SeedError("unsafe-port");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|msclkid|mc_cid|mc_eid|ref|ref_src)$/i.test(key))
      url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}
export const domainDecision = z
  .object({
    host: z.string().min(1),
    decision: z.enum(["facts-only", "link-only", "excluded"]),
    robotsUrl: z.string().url(),
    termsUrl: z.string().url(),
    checkedAt: z.string().datetime(),
    evidence: z.string().min(10),
    approvedPaths: z.array(z.string().startsWith("/")).max(100),
    exactPaths: z.boolean().optional(),
    pageCap: z.number().int().min(0).max(300),
    delayMs: z.number().int().min(1000).max(60000),
  })
  .strict();
export type DomainDecision = z.infer<typeof domainDecision>;
export const facts = z
  .object({
    title: z.string().min(1).max(200),
    canonicalUrl: z.string().url(),
    publisher: z.string().max(200).nullable(),
    type: z
      .enum([
        "resource",
        "course",
        "book",
        "repo",
        "tool",
        "community",
        "newsletter",
        "youtube",
        "jobboard",
      ])
      .nullable(),
    priceTier: z
      .enum(["free", "freemium", "paid"])
      .nullable()
      .describe(
        "Access price: free only if the page explicitly says free or freely available; freemium or paid only with stated pricing. Otherwise null.",
      ),
    language: z
      .string()
      .max(40)
      .nullable()
      .describe(
        "The natural language of the resource page, such as English. Detect from the visible text; this is not the programming language.",
      ),
    format: z.string().max(80).nullable(),
    publishedAt: z.string().max(40).nullable(),
    updatedAt: z.string().max(40).nullable(),
    availability: z.enum(["available", "unavailable", "unknown"]),
  })
  .strict();
