import { readFile } from "node:fs/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import { canonicalEditorialJson } from "../../src/lib/prepkit/listing-editorial";
import * as schema from "../../src/server/db/schema";
import {
  preparedCompanyCoverage,
  preparedOriginalCoverage,
  preparedQuestionCoverage,
  preparedRoadmapCoverage,
  seedCoverage,
} from "./coverage";
import { DIRECTORY_PAGES_FILE, importDirectoryPages } from "./directory-pages";
import {
  editorialFile,
  exportCatalogEditorial,
  readEditorialFile,
} from "./editorial";
import { importSeed } from "./import";
import { readJson, writeJson } from "./json-file";
import { checkRepositoryLink, linkHealth } from "./link-health";
import {
  LINK_ONLY_LISTINGS_FILE,
  applyLinkOnlyListings,
} from "./link-only-listings";
import { BACKFILL_FILE, approvedBackfill } from "./listing-backfill";
import {
  ORIGINAL_QUESTIONS_DIR,
  importOriginalQuestions,
  originalQuestionSummary,
  readOriginalQuestions,
} from "./original-questions";
import {
  candidateCompanySlugs,
  generatePageCandidates,
  reviewedListingFacets,
} from "./page-candidates";
import {
  QuestionApprovalError,
  applyQuestionApprovals,
  readApprovalInputs,
} from "./question-approvals";
import {
  QUESTION_APPROVED_SLUGS_FILE,
  approveQuestionSlugs,
} from "./question-approved-slugs";
import {
  QUESTION_LINK_RECHECK_FILE,
  QUESTION_PATH_AMENDMENTS_FILE,
  QUESTION_REFERENCES_FILE,
  QuestionReferenceError,
  amendmentCandidateUrls,
  assertDecisionPrepared,
  buildQuestionReferences,
  readQuestionReferenceInputs,
  recheckQuestionLinks,
  verifyQuestionReferences,
} from "./question-references";
import {
  catalogInventory,
  catalogReview,
  importRepositoryCatalog,
  readRepositoryCatalog,
} from "./repository-catalog";
import {
  ROADMAP_PRACTICE_FILE,
  applyRoadmapPractice,
} from "./roadmap-practice";
import {
  ROADMAP_STARTER_FILE,
  applyRoadmapStarter,
  rolePageSlugs,
  verifyRoadmapStarterFile,
} from "./roadmap-starter";
import {
  ROADMAP_SEED_FILE,
  ROADMAP_SEED_PREVIOUS,
  applyRoadmapSeed,
  verifyRoadmapSeedFile,
} from "./roadmaps";
import {
  SCENARIOS_DIR,
  importScenarios,
  readScenarios,
  scenarioSummary,
} from "./scenarios";
import { SeedError, domainDecision } from "./seed-evidence";
import { VALUE_LAYER_FILE, prepareValueLayer } from "./value-layer";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const load = async (file: string) => JSON.parse(await readFile(file, "utf8"));
async function main() {
  const decisions = z
    .array(domainDecision)
    .parse(await load("data/prepkit-seed/domains.json"));
  const command = process.argv[2] ?? "";
  if (command === "scenarios-validate") {
    // Prompt 67 R.1: AI-allowed round scenarios, no database needed.
    const { scenarios, problems, files } = await readScenarios(
      arg("dir") ?? SCENARIOS_DIR,
    );
    console.log(
      JSON.stringify(
        { files, problems, summary: scenarioSummary(scenarios) },
        null,
        2,
      ),
    );
    if (problems.length > 0) process.exitCode = 1;
    return;
  }
  if (command === "original-questions-validate") {
    const { questions, problems, files } = await readOriginalQuestions(
      arg("dir") ?? ORIGINAL_QUESTIONS_DIR,
    );
    console.log(
      JSON.stringify(
        { files, problems, summary: originalQuestionSummary(questions) },
        null,
        2,
      ),
    );
    if (problems.length > 0) process.exitCode = 1;
    return;
  }
  if (command === "value-layer" || command === "value-layer-verify") {
    const output = arg("output") ?? VALUE_LAYER_FILE;
    const verifying = command === "value-layer-verify";
    const stored = verifying ? await load(output) : null;
    const now =
      arg("now") ??
      (verifying
        ? z.object({ evaluatedAt: z.string().datetime() }).parse(stored)
            .evaluatedAt
        : new Date().toISOString());
    const result = await prepareValueLayer(now);
    if (
      verifying &&
      canonicalEditorialJson(stored) !== canonicalEditorialJson(result)
    )
      throw new Error("value-layer-stale");
    if (!verifying) await writeJson(output, result);
    console.log(
      JSON.stringify({
        links: result.links.length,
        bestResources: result.bestResources.length,
        gaps: result.gaps.length,
      }),
    );
    return;
  }
  if (command === "roadmap-starter-verify") {
    // Prompt 68: database-free check of the reviewed starter tracks.
    const result = verifyRoadmapStarterFile(
      await load(arg("file") ?? ROADMAP_STARTER_FILE),
      await load(arg("definitions") ?? ROADMAP_SEED_FILE),
      rolePageSlugs(await load(DIRECTORY_PAGES_FILE)),
    );
    console.log(JSON.stringify({ passed: true, ...result }));
    return;
  }
  if (command === "roadmap-seed-verify") {
    // 3x prompt 10: database-free check of the versioned roadmap
    // definitions against the prompt 61 snapshot and the reviewed catalog.
    const approved = z
      .array(z.object({ data: z.object({ slug: z.string() }) }).passthrough())
      .parse(await load(arg("approved") ?? "data/prepkit-seed/approved.json"));
    const references = z
      .object({
        questions: z.array(
          z.object({ slug: z.string(), resolution: z.string() }).passthrough(),
        ),
      })
      .passthrough()
      .parse(await load(QUESTION_REFERENCES_FILE));
    const definitions = await load(arg("file") ?? ROADMAP_SEED_FILE);
    const previous = await load(arg("previous") ?? ROADMAP_SEED_PREVIOUS);
    const recordings =
      arg("recordings") ?? "data/prepkit-seed/repository-recordings";
    const listings = new Set(approved.map((record) => record.data.slug));
    const slugs = (resolutions: string[]) =>
      new Set(
        references.questions
          .filter((q) => resolutions.includes(q.resolution))
          .map((q) => q.slug),
      );
    // Questions the reviewed plan publishes (baseline or decision).
    const result = await verifyRoadmapSeedFile(
      definitions,
      previous,
      {
        listings,
        questions: slugs(["approved-baseline", "approve-under-decision"]),
      },
      recordings,
    );
    // OD-3X-03: a question covered by an owner decision whose link is not
    // yet verified is reviewed but staged. The seed leaves it unresolved, so
    // it is reported apart from targets that no reviewed record explains.
    const { unknownTargets } = await verifyRoadmapSeedFile(
      definitions,
      previous,
      {
        listings,
        questions: slugs([
          "approved-baseline",
          "approve-under-decision",
          "staged-unverified-link",
        ]),
      },
      recordings,
    );
    const stagedQuestionTargets = result.unknownTargets.filter(
      (target) => !unknownTargets.includes(target),
    );
    const output = arg("output");
    if (output)
      await writeJson(output, {
        ...result,
        unknownTargets,
        stagedQuestionTargets,
      });
    console.log(
      JSON.stringify({
        passed: result.passed,
        roadmaps: result.roadmaps.length,
        nodes: result.roadmaps.reduce((n, r) => n + r.nodes, 0),
        weakNodes: result.roadmaps.flatMap((r) =>
          r.weakNodes.map((key) => `${r.slug}/${key}`),
        ),
        carryForwardIssues: result.carryForwardIssues,
        unknownTargets,
        stagedQuestionTargets,
      }),
    );
    if (!result.passed || unknownTargets.length) process.exitCode = 1;
    return;
  }
  if (command === "question-link-recheck") {
    // 3x prompt 06 / OD-3X-03: guarded HEAD, then a body-discarding GET when
    // the host refuses HEAD, for every question URL and staged candidate.
    const manifest = await load("data/prepkit-seed/repository-catalog.json");
    const result = await recheckQuestionLinks(manifest, {
      candidates: await amendmentCandidateUrls(
        "data/prepkit-seed/repository-recordings",
        await load(QUESTION_PATH_AMENDMENTS_FILE),
        manifest,
      ),
    });
    await writeJson(QUESTION_LINK_RECHECK_FILE, result);
    const counts: Record<string, number> = {};
    for (const link of result.links) {
      const key = link.attempts
        .map((a) => `${a.method}:${a.status}:${a.httpStatus}`)
        .join(">");
      counts[key] = (counts[key] ?? 0) + 1;
    }
    console.log(JSON.stringify({ checked: result.links.length, counts }));
    return;
  }
  if (
    command === "question-references" ||
    command === "question-references-verify"
  ) {
    // 3x prompt 06: the hash-bound question-reference plan. Verify rebuilds
    // it from the pinned inputs and fails closed on any difference.
    const inputs = await readQuestionReferenceInputs({
      approvedListings: arg("approved"),
    });
    try {
      const result =
        command === "question-references"
          ? await buildQuestionReferences(inputs)
          : await verifyQuestionReferences(
              await load(QUESTION_REFERENCES_FILE),
              inputs,
            );
      if (command === "question-references")
        await writeJson(QUESTION_REFERENCES_FILE, result);
      console.log(JSON.stringify(result.summary));
    } catch (error) {
      if (!(error instanceof QuestionReferenceError)) throw error;
      console.error(error.code);
      process.exitCode = 1;
    }
    return;
  }
  if (["catalog-prepare", "catalog-links"].includes(command)) {
    const file = arg("file") ?? "data/prepkit-seed/repository-catalog.json";
    if (command === "catalog-prepare") {
      const acquired = await readRepositoryCatalog(
        arg("recordings") ?? "data/prepkit-seed/repository-recordings",
        await readEditorialFile(
          arg("editorial") ?? "data/prepkit-seed/listing-editorial.json",
          arg("recordings") ?? "data/prepkit-seed/repository-recordings",
        ),
      );
      // --preserve-reviews keeps the review and link evidence of identities
      // that are byte-for-byte unchanged; anything new or changed is pending.
      const prior = process.argv.includes("--preserve-reviews")
        ? new Map(
            catalogReview
              .parse(await load(file))
              .entries.map((entry) => [
                JSON.stringify([
                  entry.sourceId,
                  entry.sourceKey,
                  entry.kind,
                  entry.contentHash,
                  entry.title,
                  entry.url,
                ]),
                entry,
              ]),
          )
        : new Map();
      await writeJson(file, {
        version: 1,
        entries: acquired.entries.map((entry) => {
          const kept = prior.get(
            JSON.stringify([
              entry.sourceId,
              entry.sourceKey,
              entry.kind,
              entry.contentHash,
              entry.title,
              entry.url,
            ]),
          );
          const acquiredReview = acquired.acquisition.find(
            (r) =>
              r.row.sourceId === entry.sourceId &&
              r.row.sourceKey === entry.sourceKey,
          );
          return {
            ...entry,
            review:
              kept?.review ??
              (acquiredReview
                ? {
                    status: "approved",
                    reason: acquiredReview.row.review.reason,
                  }
                : {
                    status: "pending",
                    reason: "Awaiting editorial review",
                  }),
            link:
              kept?.link ??
              acquired.acquisition.find(
                (r) =>
                  r.row.sourceId === entry.sourceId &&
                  r.row.sourceKey === entry.sourceKey,
              )?.candidate.link ??
              null,
          };
        }),
      });
      console.log(JSON.stringify({ candidates: acquired.entries.length }));
    } else {
      const manifest = catalogReview.parse(await load(file));
      const groups = new Map<
        string,
        Array<(typeof manifest.entries)[number]>
      >();
      // --pending-only leaves approved entries' dated evidence untouched.
      const pendingOnly = process.argv.includes("--pending-only");
      const onlySources = arg("sources")
        ? new Set(arg("sources")?.split(","))
        : null;
      for (const entry of manifest.entries) {
        if (pendingOnly && entry.review.status === "approved") continue;
        if (onlySources && !onlySources.has(entry.sourceId)) continue;
        const host = new URL(entry.url).hostname;
        const group = groups.get(host) ?? [];
        group.push(entry);
        groups.set(host, group);
      }
      const queues = [...groups.values()];
      let checked = 0;
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          while (queues.length) {
            const entries = queues.shift();
            if (!entries) break;
            for (const entry of entries) {
              const link = await checkRepositoryLink(entry.url, entry.sourceId);
              entry.link = { ...link, checkedAt: link.checkedAt.toISOString() };
              // Canonicalization changes require source/editorial review, not a silent URL rewrite.
              if (link.url !== entry.url)
                entry.link = {
                  ...entry.link,
                  status: "unverified",
                  reviewRequired: true,
                };
              if (++checked % 100 === 0)
                console.log(JSON.stringify({ checked }));
              await new Promise((resolve) => setTimeout(resolve, 500));
            }
          }
        }),
      );
      await writeJson(file, manifest);
      console.log(
        JSON.stringify({
          checked,
          healthy: manifest.entries.filter((e) => e.link?.status === "healthy")
            .length,
        }),
      );
    }
    return;
  }

  if (command === "coverage") {
    const approved = await readJson(
      arg("file") ?? "data/prepkit-seed/approved.json",
    );
    // 3x prompt 02: candidates come from the registries, the reviewed company
    // register and reviewed topic/role intersections before coverage runs.
    const pages = generatePageCandidates({
      existing: z
        .array(z.unknown())
        .parse(await readJson("data/prepkit-seed/launch-pages.json")),
      companies: candidateCompanySlugs(
        [
          ...z
            .array(z.unknown())
            .parse(await readJson("data/prepkit-seed/ai-policy-register.json")),
          // 3x prompt 14: reviewed company revisions (prompt 08) add their
          // companies, so a new dated process yields a candidate.
          ...(process.argv.includes("--prepared")
            ? z
                .object({ rows: z.array(z.unknown()) })
                .passthrough()
                .parse(
                  await readJson(
                    "data/prepkit-seed/company-policy-revisions.json",
                  ),
                ).rows
            : []),
        ],
        approved,
      ),
      listings: reviewedListingFacets(approved),
    });
    const roadmapFile = arg("roadmaps");
    const evaluatedAt = arg("now");
    // 3x prompt 14: `--prepared` computes launch eligibility from every
    // prepared artifact, not only the listing manifest: reviewed roadmap
    // definitions, prepared-public question references and reviewed company
    // process facts. Thresholds are the unchanged runtime guard.
    const prepared = process.argv.includes("--prepared");
    const report = seedCoverage(
      pages,
      approved,
      evaluatedAt
        ? new Date(z.string().datetime().parse(evaluatedAt))
        : new Date(),
      roadmapFile
        ? await readJson(roadmapFile)
        : prepared
          ? preparedRoadmapCoverage(
              await readJson("data/prepkit-seed/roadmap-definitions.json"),
            )
          : [],
      prepared
        ? {
            questions: preparedQuestionCoverage(
              await readJson("data/prepkit-seed/question-references.json"),
            ),
            companies: preparedCompanyCoverage(
              await readJson("data/prepkit-seed/ai-policy-register.json"),
              await readJson("data/prepkit-seed/company-policy-revisions.json"),
            ),
            // 2026-12-09: validated original questions count for topic and
            // language candidates only. An invalid file stops the run.
            originals: await (async () => {
              const read = await readOriginalQuestions();
              if (read.problems.length)
                throw new Error("original-questions-invalid");
              return preparedOriginalCoverage(read.questions);
            })(),
          }
        : {},
    );
    await writeJson("data/prepkit-seed/coverage.json", report);
    await writeJson("data/prepkit-seed/launch-pages.json", report.pages);
    console.log(
      JSON.stringify({
        counts: report.counts,
        shortfalls: report.shortfalls,
        eligibility: report.eligibility,
      }),
    );
    return;
  }
  const environment = z
    .object({
      DATABASE_URL: z.string().url(),
      PREPKIT_SEED_ACTOR_ID: z.string().uuid().optional(),
    })
    .safeParse({
      DATABASE_URL: process.env.DATABASE_URL,
      PREPKIT_SEED_ACTOR_ID: process.env.PREPKIT_SEED_ACTOR_ID,
    });
  if (!environment.success) throw new SeedError("invalid-seed-environment");
  const connection = postgres(environment.data.DATABASE_URL, {
    max: 1,
    prepare: false,
    onnotice: () => {},
  });
  const db = drizzle(connection, { schema });
  try {
    if (command === "scenarios-import" || command === "scenarios-dry-run") {
      // Prompt 67 R.1: drafts stay drafts until the file says approved.
      const result = await importScenarios(db, {
        dryRun: command === "scenarios-dry-run",
        dir: arg("dir") ?? SCENARIOS_DIR,
      });
      console.log(JSON.stringify(result, null, 2));
    } else if (
      command === "original-questions-import" ||
      command === "original-questions-dry-run"
    ) {
      // Content-depth program (2026-12-09): the audited publication path for
      // PrepKit original questions (see `./original-questions.ts`). The
      // report carries the approved count and digest before and after.
      const result = await importOriginalQuestions(db, {
        dryRun: command === "original-questions-dry-run",
        dir: arg("dir") ?? ORIGINAL_QUESTIONS_DIR,
      });
      const { questions: _questions, ...totals } = result;
      console.log(JSON.stringify(totals, null, 2));
      console.log(
        JSON.stringify(
          result.questions.filter((item) => item.action !== "unchanged"),
        ),
      );
    } else if (
      command === "directory-pages-import" ||
      command === "directory-pages-dry-run"
    ) {
      // 3x prompt 14: reviewed directory pages publish only through this
      // audited, guard-checked path (see `./directory-pages.ts`).
      // The public readers it reuses cache through Redis when REDIS_URL is
      // set. A one-shot CLI reads PostgreSQL through a process-local cache
      // instead, so no network client keeps the process alive after the run.
      // biome-ignore lint/performance/noDelete: an empty string is still "set".
      delete process.env.REDIS_URL;
      const result = await importDirectoryPages(
        db,
        await load(arg("file") ?? DIRECTORY_PAGES_FILE),
        { dryRun: command === "directory-pages-dry-run" },
      );
      console.log(JSON.stringify(result));
    } else if (command === "editorial-export") {
      const output = arg("output");
      if (!output) throw new Error("editorial-export-output-required");
      const result = await exportCatalogEditorial(
        db,
        editorialFile.parse(
          await load(
            arg("editorial") ?? "data/prepkit-seed/listing-editorial.json",
          ),
        ),
        catalogReview.parse(
          await load(
            arg("file") ?? "data/prepkit-seed/repository-catalog.json",
          ),
        ),
        arg("recordings") ?? "data/prepkit-seed/repository-recordings",
      );
      await writeJson(output, result);
      console.log(JSON.stringify({ exported: result.entries.length }));
    } else if (command === "catalog-import" || command === "catalog-dry-run") {
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      const reviewedAt = arg("now");
      const result = await importRepositoryCatalog(
        db,
        environment.data.PREPKIT_SEED_ACTOR_ID,
        await load(arg("file") ?? "data/prepkit-seed/repository-catalog.json"),
        arg("recordings") ?? "data/prepkit-seed/repository-recordings",
        {
          dryRun: command === "catalog-dry-run",
          editorial: await readEditorialFile(
            arg("editorial") ?? "data/prepkit-seed/listing-editorial.json",
            arg("recordings") ?? "data/prepkit-seed/repository-recordings",
          ),
          // The date on which the recorded link evidence is judged. Only
          // `pnpm db:bootstrap` sets it, to the day of the last link review,
          // so that a later clone can still load the reviewed snapshot.
          now: reviewedAt
            ? new Date(z.string().datetime().parse(reviewedAt))
            : undefined,
          // Content-depth 2026-12-10: applied only at its exact reviewed hash.
          backfill: approvedBackfill(
            await readJson(arg("backfill") ?? BACKFILL_FILE, null),
          ),
        },
      );
      if (command === "catalog-import")
        await writeJson(
          arg("output") ?? "data/prepkit-seed/approved.json",
          result.approved,
        );
      console.log(
        JSON.stringify({
          sync: result.sync,
          publication: result.publication,
          roadmapsApproved: result.roadmapsApproved,
          duplicateReferences: result.duplicateReferences,
          editorial: result.editorial,
          backfill: result.backfill,
          dryRun: command === "catalog-dry-run",
        }),
      );
    } else if (
      command === "roadmap-seed" ||
      command === "roadmap-seed-dry-run"
    ) {
      // Prompt 61 (P1.5): reviewed roadmap definitions, resolved against
      // approved rows. 3x prompt 10: seed-owned roadmaps at an older
      // revision gain node values only; other existing slugs never change.
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      const result = await applyRoadmapSeed(
        db,
        environment.data.PREPKIT_SEED_ACTOR_ID,
        await load(arg("file") ?? ROADMAP_SEED_FILE),
        {
          dryRun: command === "roadmap-seed-dry-run",
          // 3x prompt 10: refuse a file that drops or rewrites a reviewed
          // prompt 61 roadmap instead of versioning it.
          previous: await load(arg("previous") ?? ROADMAP_SEED_PREVIOUS),
          recordings:
            arg("recordings") ?? "data/prepkit-seed/repository-recordings",
        },
      );
      const output = arg("output");
      if (output) await writeJson(output, result);
      console.log(JSON.stringify(result));
    } else if (
      command === "roadmap-practice" ||
      command === "roadmap-practice-dry-run"
    ) {
      // Prompt 64 P1-2: reviewed "Check yourself" questions per roadmap
      // step, resolved against approved original questions.
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      const result = await applyRoadmapPractice(
        db,
        environment.data.PREPKIT_SEED_ACTOR_ID,
        await load(arg("file") ?? ROADMAP_PRACTICE_FILE),
        await load(arg("definitions") ?? ROADMAP_SEED_FILE),
        { dryRun: command === "roadmap-practice-dry-run" },
      );
      console.log(JSON.stringify(result));
    } else if (
      command === "roadmap-starter" ||
      command === "roadmap-starter-dry-run"
    ) {
      // Prompt 68: reviewed starter steps of PrepKit-written roadmaps,
      // written by an admin actor; unlisted roadmaps are never touched.
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      const result = await applyRoadmapStarter(
        db,
        environment.data.PREPKIT_SEED_ACTOR_ID,
        await load(arg("file") ?? ROADMAP_STARTER_FILE),
        await load(arg("definitions") ?? ROADMAP_SEED_FILE),
        {
          dryRun: command === "roadmap-starter-dry-run",
          rolePages: rolePageSlugs(await load(DIRECTORY_PAGES_FILE)),
        },
      );
      console.log(JSON.stringify(result));
    } else if (
      command === "link-only-listings" ||
      command === "link-only-listings-dry-run"
    ) {
      // Prompt 65 L.4: reviewed link-only reading-list entries, written
      // through the audited listing writer by an admin actor.
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      const result = await applyLinkOnlyListings(
        db,
        environment.data.PREPKIT_SEED_ACTOR_ID,
        await load(arg("file") ?? LINK_ONLY_LISTINGS_FILE),
        { dryRun: command === "link-only-listings-dry-run" },
      );
      console.log(JSON.stringify(result));
    } else if (
      command === "question-approve" ||
      command === "question-approve-dry-run"
    ) {
      // Prompt 61 (owner decision D2): a named, reviewed approval decision,
      // applied through the audited editorial service after every source,
      // manifest, ledger and provenance check passes for every question.
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      const decisionId = arg("decision");
      if (!decisionId) throw new SeedError("approval-decision-required");
      const inputs = await readApprovalInputs(
        arg("file") ?? "data/prepkit-seed/question-approvals.json",
        arg("manifest") ?? "data/prepkit-seed/repository-catalog.json",
        arg("definitions") ?? "data/prepkit-seed/roadmap-definitions.json",
      );
      try {
        // 3x prompt 06: a decision runs only against a current reference
        // plan that prepared each of its entries (fails closed when stale).
        assertDecisionPrepared(
          await verifyQuestionReferences(
            await load(QUESTION_REFERENCES_FILE),
            await readQuestionReferenceInputs({
              approvedListings: arg("approved"),
            }),
          ),
          inputs.raw,
          decisionId,
        );
        const result = await applyQuestionApprovals(
          db,
          environment.data.PREPKIT_SEED_ACTOR_ID,
          inputs.raw,
          {
            decisionId,
            manifest: inputs.manifest,
            roadmapDefinitions: inputs.roadmapDefinitions,
            recordings:
              arg("recordings") ?? "data/prepkit-seed/repository-recordings",
            dryRun: command === "question-approve-dry-run",
          },
        );
        const output = arg("output");
        if (output) await writeJson(output, result);
        const { questions: _questions, ...summary } = result;
        console.log(JSON.stringify(summary));
      } catch (error) {
        if (error instanceof QuestionReferenceError) {
          console.error(error.code);
          process.exitCode = 1;
          return;
        }
        if (!(error instanceof QuestionApprovalError)) throw error;
        // The report holds keys, slugs and check names only.
        const output = arg("output");
        if (output && error.report) await writeJson(output, error.report);
        console.error(error.code);
        process.exitCode = 1;
      }
    } else if (command === "question-approve-slugs") {
      // The public directory's approved question slugs, applied to a new
      // database. Every row must still match the reviewed manifest.
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      const result = await approveQuestionSlugs(
        db,
        environment.data.PREPKIT_SEED_ACTOR_ID,
        await load(arg("file") ?? QUESTION_APPROVED_SLUGS_FILE),
        await load("data/prepkit-seed/repository-catalog.json"),
      );
      console.log(JSON.stringify(result));
    } else if (command === "catalog-inventory") {
      const inventory = await catalogInventory(
        db,
        await load(arg("file") ?? "data/prepkit-seed/repository-catalog.json"),
        await load(arg("approved") ?? "data/prepkit-seed/approved.json"),
        await readEditorialFile(
          arg("editorial") ?? "data/prepkit-seed/listing-editorial.json",
          arg("recordings") ?? "data/prepkit-seed/repository-recordings",
        ),
      );
      const output = arg("output");
      if (output) await writeJson(output, inventory);
      console.log(
        JSON.stringify({
          summary: inventory.summary,
          outside: inventory.derivedRecordsOutsideManifest,
          problems: inventory.problems.length,
        }),
      );
      if (inventory.problems.length) process.exitCode = 1;
    } else if (command === "import" || command === "dry-run") {
      if (!environment.data.PREPKIT_SEED_ACTOR_ID)
        throw new SeedError("seed-actor-required");
      console.log(
        JSON.stringify(
          await importSeed(
            db,
            environment.data.PREPKIT_SEED_ACTOR_ID,
            await load(arg("file") ?? "data/prepkit-seed/approved.json"),
            { dryRun: command === "dry-run" },
          ),
        ),
      );
    } else if (command === "links") {
      const rows = await db
        .select({ url: schema.listings.url })
        .from(schema.listings);
      const questionRows = await db
        .select({ url: schema.questions.externalUrl })
        .from(schema.questions);
      const results = await linkHealth(
        db,
        [...rows, ...questionRows].map((r) => r.url),
        decisions,
      );
      console.log(
        JSON.stringify({
          checked: results.length,
          reviewRequired: results.filter((r) => r.reviewRequired).length,
        }),
      );
    } else throw new SeedError("unknown-command");
  } finally {
    await connection.end();
  }
}
main().catch((error) => {
  // Never stringify providers, Zod issues, database errors, or environment values.
  const known =
    error instanceof Error &&
    (/^(catalog|publication|editorial|growth|question-slugs)-[a-z-]+$/.test(
      error.message,
    ) ||
      /^roadmap-seed-carry-forward(?::[A-Za-z0-9,:-]+)+$/.test(error.message) ||
      // 3x prompt 14: page paths, slugs and failed guard checks only.
      /^directory-page-[a-z-]+(?:[:\n][a-z0-9:, \n-]*)?$/.test(error.message) ||
      // 2026-12-09: seed file paths, slugs and contract messages only.
      /^original-questions?-[a-z-]+(?:\n[\s\S]*)?$/.test(error.message) ||
      /^scenarios-[a-z-]+(?:\n[\s\S]*)?$/.test(error.message) ||
      // Prompt 64 P1-2: roadmap slugs, step keys and question slugs only.
      /^roadmap-practice-[a-z-]+(?:\n[a-z0-9:\n.-]*)?$/.test(error.message) ||
      // Prompt 68: roadmap slugs, step keys and issue codes only.
      /^roadmap-starter-[a-z-]+(?:\n[a-z0-9:/\n.-]*)?$/.test(error.message) ||
      // Prompt 65 L.4: issue codes and listing slugs only.
      /^link-only-listings-[a-z-]+(?:\n[a-z0-9:\n-]*)?$/.test(error.message))
      ? error.message
      : null;
  const cause = error?.cause ?? error;
  const constraint =
    typeof cause?.constraint_name === "string" &&
    /^prepkit_[a-z_]+$/.test(cause.constraint_name)
      ? cause.constraint_name
      : null;
  console.error(
    error instanceof SeedError
      ? error.code
      : (known ?? constraint ?? "seed-command-failed"),
  );
  if (error instanceof z.ZodError)
    console.error(
      JSON.stringify(
        error.issues.map((issue) => ({ code: issue.code, path: issue.path })),
      ),
    );
  else if (error?.code === "BAD_REQUEST" || error?.code === "CONFLICT")
    console.error(error.code);
  process.exitCode = 1;
});
