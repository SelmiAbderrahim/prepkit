import { createHash } from "node:crypto";

/**
 * Company AI-policy change detection (prompt 67, Phase 4). Plain ESM so the
 * policy seed script (Node, no build step) and the server's admin write path
 * share one implementation; `prepkit-company-policy-changes.d.mts` types it
 * for TypeScript. Deterministic, field-level, no model.
 */

/** The policy fields a change entry can name, in display order. */
export const POLICY_CHANGE_FIELDS = [
  "allowsAI",
  "verificationStatus",
  "policySourceUrl",
  "sourcePublishedAt",
];

/** Only `ai_policy` ships; the column admits later change types. */
export const COMPANY_CHANGE_TYPES = ["ai_policy"];

const day = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const text = value instanceof Date ? value.toISOString() : String(value);
  return text.slice(0, 10);
};

/** One field's comparable value: dates as UTC days, the rest as trimmed text. */
export function policyFieldValue(record, field) {
  if (!record) return null;
  const value = record[field];
  if (value === null || value === undefined) return null;
  return field === "sourcePublishedAt" ? day(value) : String(value).trim();
}

/**
 * The idempotency key of one change: the same company, field, old value,
 * new value and source date always give the same key, whichever write path
 * found it, so the same edit never makes two entries.
 */
export function policyChangeKey(change) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        change.companyId,
        change.changeType,
        change.field,
        change.oldValue,
        change.newValue,
        change.sourceDate,
      ]),
    )
    .digest("hex");
}

/**
 * Field-level changes between two policy records of one company. A new
 * company (no `before`) is not a change: nobody can have saved it yet. A
 * record whose tracked fields are unchanged yields nothing.
 */
export function detectPolicyChanges(before, after, companyId) {
  if (!before || !after) return [];
  const sourceDate = policyFieldValue(after, "sourcePublishedAt");
  const sourceUrl = policyFieldValue(after, "policySourceUrl");
  return POLICY_CHANGE_FIELDS.flatMap((field) => {
    const oldValue = policyFieldValue(before, field);
    const newValue = policyFieldValue(after, field);
    if (oldValue === newValue) return [];
    const change = {
      companyId,
      changeType: "ai_policy",
      field,
      oldValue,
      newValue,
      sourceUrl,
      sourceDate,
    };
    return [{ ...change, idempotencyKey: policyChangeKey(change) }];
  });
}

// ── Company derivation from register rows (shared with the seed) ───────────

const isVerified = (row) =>
  row.evidenceStatus === "verified_primary" ||
  row.evidenceStatus === "verified_corroborated";

/** The company's verification status from its active register rows. */
export function registerVerification(rows) {
  return rows.some((row) => row.evidenceStatus === "verified_primary")
    ? "verified"
    : rows.some((row) => row.evidenceStatus === "verified_corroborated")
      ? "secondhand"
      : "unverified";
}

/**
 * The company's AI-use status. A source that is silent on AI use (unknown
 * and unverified, such as a job posting) is kept as a round with its
 * evidence, but it does not overrule a verified source that states a rule.
 * Any other unknown still wins.
 */
export function registerAllowsAI(allRows, verification) {
  const stated = allRows.filter(
    (row) =>
      !(row.allowsAI === "unknown" && row.evidenceStatus === "unverified"),
  );
  const rows = stated.some(isVerified) ? stated : allRows;
  const values = new Set(rows.map((row) => row.allowsAI));
  if (values.has("unknown")) return "unknown";
  const value =
    values.size > 1 || values.has("some_rounds")
      ? "some_rounds"
      : rows[0].allowsAI;
  return verification === "unverified" && value === "yes" ? "unknown" : value;
}

/** The row whose source and date the company cites. */
export function registerPrimary(rows) {
  return (
    rows.find((row) => row.evidenceStatus === "verified_primary") ??
    rows.find((row) => row.evidenceStatus === "verified_corroborated") ??
    rows[0]
  );
}

/** The tracked policy fields the seed writes for one company's active rows. */
export function registerPolicy(rows) {
  const verification = registerVerification(rows);
  const primary = registerPrimary(rows);
  return {
    allowsAI: registerAllowsAI(rows, verification),
    verificationStatus: verification,
    policySourceUrl: primary.sourceUrl,
    sourcePublishedAt: primary.sourceDate,
  };
}

/**
 * Past changes from the reviewed register (C.3): replay the baseline rows,
 * then each reviewed revision day in order, and diff each company's policy
 * before and after that day. Only exact stored values and dates are used:
 * the register rows and their review days. A company that first appears on
 * a day is not a change.
 */
export function registerHistory(baseline, revisions, companyIds) {
  const days = [...new Set(revisions.map((row) => row.verifiedAt))].sort();
  let active = [...baseline];
  const history = [];
  for (const reviewDay of days) {
    const added = revisions.filter((row) => row.verifiedAt === reviewDay);
    const superseded = new Set(
      added.map((row) => row.supersedes).filter(Boolean),
    );
    const next = [...active.filter((row) => !superseded.has(row.id)), ...added];
    for (const company of new Set(added.map((row) => row.company))) {
      const companyId = companyIds.get(company);
      if (!companyId) continue;
      const beforeRows = active.filter((row) => row.company === company);
      const afterRows = next.filter((row) => row.company === company);
      if (!beforeRows.length) continue;
      for (const change of detectPolicyChanges(
        registerPolicy(beforeRows),
        registerPolicy(afterRows),
        companyId,
      ))
        history.push({ ...change, recordedOn: reviewDay });
    }
    active = next;
  }
  return history;
}
