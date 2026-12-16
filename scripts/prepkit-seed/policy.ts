import { z } from "zod";
import { companyData } from "../../src/lib/prepkit/companies";
import { slugify } from "../../src/lib/prepkit/slugs";

export const processFacts = z
  .object({
    company: z.string().min(1).max(160),
    sourceUrl: z.string().url(),
    observedAt: z.string().datetime(),
    rounds: z
      .array(
        z
          .object({
            name: z.string().min(1).max(120),
            format: z.string().min(1).max(200),
            durationMinutes: z.number().int().min(1).max(1440).nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();
const policyRow = z
  .object({
    company: z.string(),
    allowsAI: z.enum(["yes", "no", "some_rounds", "unknown"]),
    aiPolicyNotes: z.string(),
    sourceUrl: z.string().url(),
    sourceDate: z.string().date().nullable(),
    verifiedAt: z.string().date(),
    evidenceStatus: z.enum([
      "verified_primary",
      "verified_corroborated",
      "unverified",
    ]),
    roundsAffected: z.array(z.string()),
    contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    stalenessWindowDays: z.number().int().min(1).max(365),
  })
  .passthrough();
/** AI rules come exclusively from the reviewed prompt-03 register. A source
 * without a dated rule never becomes permission, even when a scraper says so. */
export function companyFromFacts(
  raw: unknown,
  rawRegister: unknown,
  actorId: string,
) {
  const process = processFacts.parse(raw);
  const rows = z
    .array(policyRow)
    .parse(rawRegister)
    .filter((r) => r.company.toLowerCase() === process.company.toLowerCase());
  const dated = rows.filter(
    (r) =>
      r.sourceDate &&
      ["verified_primary", "verified_corroborated"].includes(r.evidenceStatus),
  );
  const primary =
    dated.find((r) => r.evidenceStatus === "verified_primary") ?? dated[0];
  const values = new Set(dated.map((r) => r.allowsAI));
  const allowsAI = !primary
    ? "unknown"
    : values.size > 1
      ? "some_rounds"
      : primary.allowsAI;
  const observed = process.observedAt.slice(0, 10);
  return {
    data: companyData.parse({
      slug: slugify(process.company),
      name: process.company,
      logo: null,
      interviewProcess: process.rounds.map((r) => ({
        ...r,
        allowsAI: "unknown",
        notes: "",
      })),
      allowsAI,
      aiPolicyNotes: rows.length
        ? rows.map((r) => r.aiPolicyNotes).join(" ")
        : "No dated public AI-use rule has been verified. Confirm the instructions with your recruiter.",
      sourceUrl: primary?.sourceUrl ?? process.sourceUrl,
      // The fallback is explicitly an observation date in the evidence below.
      sourcePublishedAt: primary?.sourceDate ?? observed,
      verifiedAt: primary?.verifiedAt ?? observed,
      verifiedBy: actorId,
      verificationStatus: !primary
        ? "unverified"
        : primary.evidenceStatus === "verified_primary"
          ? "verified"
          : "secondhand",
      policyStaleDays: rows.length
        ? Math.min(...rows.map((r) => r.stalenessWindowDays))
        : 1,
      salaries: [],
      status: "pending",
    }),
    policyEvidence: rows.map((r) => ({
      sourceUrl: r.sourceUrl,
      sourcePublishedAt: r.sourceDate ?? observed,
      evidenceStatus: r.sourceDate ? r.evidenceStatus : ("unverified" as const),
      contentHash: r.contentHash,
    })),
    evidence: {
      process,
      policyRows: rows,
      policyDateBasis: primary ? "register" : "observation-only-unverified",
    },
  };
}
