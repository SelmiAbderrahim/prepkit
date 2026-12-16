import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import postgres from "postgres";

import {
  detectPolicyChanges,
  registerAllowsAI,
  registerHistory,
  registerPrimary,
  registerVerification,
} from "./prepkit-company-policy-changes.mjs";
import { validateCompanyPolicyRevisions } from "./prepkit-company-policy-contract.mjs";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl)
  throw new Error("DATABASE_URL is required to seed company policies");
const register = JSON.parse(
  await readFile(
    new URL("../data/prepkit-seed/ai-policy-register.json", import.meta.url),
    "utf8",
  ),
);
// This CLI is the company seed service boundary. The stable UUID identifies
// this service in the existing editorial audit aggregate; it is not a user.
const actorId = "7621d06a-dfd8-5f20-90c2-f1d556dcfddb";
const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
};
const hash = (value) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
// `fetchedTextHashBasis` describes how a hash was taken; it is not evidence.
// Rewording it must not append a second copy of an observation.
const observationHash = (snapshot) =>
  hash({
    ...snapshot,
    ...(snapshot.manualFetch
      ? { manualFetch: { ...snapshot.manualFetch, fetchedTextHashBasis: null } }
      : {}),
  });
const revisions = JSON.parse(
  await readFile(
    new URL(
      "../data/prepkit-seed/company-policy-revisions.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const validated = validateCompanyPolicyRevisions(register, revisions);
const superseded = validated.superseded;
// Prompt 67 C.3: the baseline before any revision, for the change history.
const baseline = [...register];
register.push(...validated.rows);
const sql = postgres(databaseUrl, { max: 1 });

const slugify = (value) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const groups = Map.groupBy(register, (row) => row.company);
// Prompt 67: the derivation lives in the shared change module, so the change
// history replays exactly what this seed writes.
const status = registerVerification;
const allowsAI = registerAllowsAI;

try {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('prepkit-company-policy-seed'))`;
    const patterns = [
      "arrays",
      "binary-search",
      "dynamic-programming",
      "graphs",
      "sliding-window",
      "system-design",
      "trees",
      "two-pointers",
    ];
    for (const [index, pattern] of patterns.entries()) {
      await tx`insert into prepkit_question_patterns (id, slug, name_key, sort_order, published_at)
        values (${pattern}, ${pattern}, ${`prepkit.questionPatterns.${pattern}`}, ${(index + 1) * 10}, now())
        on conflict (id) do update set sort_order = excluded.sort_order, updated_at = now()
        where prepkit_question_patterns.sort_order is distinct from excluded.sort_order`;
    }
    for (const [company, allRows] of groups) {
      const rows = allRows.filter((row) => !superseded.has(row.id));
      const verification = status(rows);
      const primary = registerPrimary(rows);
      const rounds = rows.flatMap(
        (row) =>
          row.processStages?.map((stage) => ({
            ...stage,
            allowsAI: row.allowsAI,
            evidenceStatus: row.evidenceStatus,
            verifiedAt: row.verifiedAt,
            roleScope: row.roleScope,
            regionScope: row.regionScope,
          })) ?? [
            {
              name: row.roundsAffected.join("; "),
              format: row.roleScope,
              durationMinutes: null,
              allowsAI: row.allowsAI,
              notes: `${row.aiPolicyNotes} ${row.proctoringNotes}`,
              // Prompt 3x-02: each stage cites the register row it came from.
              sourceUrl: row.sourceUrl,
              sourcePublishedAt: row.sourceDate,
              evidenceStatus: row.evidenceStatus,
              verifiedAt: row.verifiedAt,
              roleScope: row.roleScope,
              regionScope: row.regionScope,
            },
          ],
      );
      const incomingEvidence = allRows.map((row) => ({
        sourceUrl: row.sourceUrl,
        sourcePublishedAt: row.sourceDate,
        evidenceStatus: row.evidenceStatus,
        contentHash: row.contentHash,
        registerRowId: row.id,
        snapshot: row,
      }));
      const [current] = await tx`select * from prepkit_companies
        where slug = ${slugify(company)} for update`;
      // Preserve every previous observation, including imported evidence that
      // is not in this register. A replay appends nothing.
      const evidence = [...(current?.policy_evidence ?? [])];
      for (const entry of incomingEvidence) {
        if (
          !evidence.some(
            (old) =>
              old.registerRowId === entry.registerRowId &&
              old.contentHash === entry.contentHash &&
              old.snapshot &&
              observationHash(old.snapshot) === observationHash(entry.snapshot),
          )
        )
          evidence.push(entry);
      }
      const beforeVersion = current?.version ?? 0;
      const changed = await tx`
        insert into prepkit_companies (
          slug, name, interview_process, allows_ai, ai_policy_notes,
          policy_source_url, policy_evidence, source_published_at, verified_at,
          verification_status, policy_stale_days, salaries, status, search_text
        ) values (
          ${slugify(company)}, ${company}, ${tx.json(rounds)}, ${allowsAI(rows, verification)},
          ${rows.map((row) => row.aiPolicyNotes).join(" ")}, ${primary.sourceUrl},
          ${tx.json(evidence)}, ${primary.sourceDate}, ${primary.verifiedAt}, ${verification},
          ${verification === "unverified" ? 1 : 90}, '[]'::jsonb,
          'approved', ${rounds.map((round) => `${round.name} ${round.format}`).join(" ")}
        )
        on conflict (slug) do update set
          name = excluded.name,
          interview_process = excluded.interview_process,
          allows_ai = excluded.allows_ai,
          ai_policy_notes = excluded.ai_policy_notes,
          policy_source_url = excluded.policy_source_url,
          policy_evidence = excluded.policy_evidence,
          source_published_at = excluded.source_published_at,
          verified_at = excluded.verified_at,
          verification_status = excluded.verification_status,
          policy_stale_days = excluded.policy_stale_days,
          search_text = excluded.search_text,
          version = prepkit_companies.version + 1,
          updated_at = now()
        where (prepkit_companies.name, prepkit_companies.interview_process,
               prepkit_companies.allows_ai, prepkit_companies.ai_policy_notes,
               prepkit_companies.policy_source_url, prepkit_companies.policy_evidence,
               prepkit_companies.source_published_at, prepkit_companies.verified_at,
               prepkit_companies.verification_status,
               prepkit_companies.policy_stale_days, prepkit_companies.search_text)
          is distinct from (excluded.name, excluded.interview_process,
               excluded.allows_ai, excluded.ai_policy_notes,
               excluded.policy_source_url, excluded.policy_evidence,
               excluded.source_published_at, excluded.verified_at,
               excluded.verification_status, excluded.policy_stale_days,
               excluded.search_text)
        returning id, version
      `;
      if (changed.length && current) {
        // Prompt 67 C.2: a changed policy becomes draft entries for an admin
        // to publish with a note. The same edit through the console gives
        // the same idempotency key, so it is never recorded twice.
        const entries = detectPolicyChanges(
          {
            allowsAI: current.allows_ai,
            verificationStatus: current.verification_status,
            policySourceUrl: current.policy_source_url,
            sourcePublishedAt: current.source_published_at,
          },
          {
            allowsAI: allowsAI(rows, verification),
            verificationStatus: verification,
            policySourceUrl: primary.sourceUrl,
            sourcePublishedAt: primary.sourceDate,
          },
          current.id,
        );
        for (const entry of entries)
          await tx`insert into prepkit_company_changes
            (company_id, change_type, field, old_value, new_value, source_url,
             source_date, status, origin, idempotency_key)
            values (${entry.companyId}, ${entry.changeType}, ${entry.field},
              ${entry.oldValue}, ${entry.newValue}, ${entry.sourceUrl},
              ${entry.sourceDate}, 'draft', 'seed', ${entry.idempotencyKey})
            on conflict (idempotency_key) do nothing`;
      }
      if (changed.length) {
        const requestHash = hash({ rounds, evidence, verification });
        await tx`insert into prepkit_editorial_audit_events
          (actor_user_id, aggregate, entity_id, action, reason, idempotency_key, request_hash)
          values (${actorId}, 'company', ${changed[0].id},
            ${beforeVersion ? "update" : "create"},
            'Company policy register seed v2; append-only evidence snapshots',
            ${`company-policy-v2:${changed[0].id}:${changed[0].version}`}, ${requestHash})`;
      }
    }
    // Prompt 67 C.3: past changes replayed from the reviewed register,
    // published as found. They are history only and never send an alert.
    const companyIds = new Map(
      (await tx`select id, name from prepkit_companies`).map((row) => [
        row.name,
        row.id,
      ]),
    );
    for (const entry of registerHistory(baseline, validated.rows, companyIds))
      await tx`insert into prepkit_company_changes
        (company_id, change_type, field, old_value, new_value, source_url,
         source_date, recorded_at, status, origin, published_at, idempotency_key)
        values (${entry.companyId}, ${entry.changeType}, ${entry.field},
          ${entry.oldValue}, ${entry.newValue}, ${entry.sourceUrl},
          ${entry.sourceDate}, ${entry.recordedOn}, 'published', 'backfill',
          ${entry.recordedOn}, ${entry.idempotencyKey})
        on conflict (idempotency_key) do nothing`;
  });
  console.log(
    `Seeded ${groups.size} company policy records from the reviewed prompt 03 register.`,
  );
} finally {
  await sql.end();
}
