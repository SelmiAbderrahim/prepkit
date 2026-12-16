// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import {
  QUESTION_LINK_FRESHNESS_DAYS,
  type QuestionReferenceInputs,
  amendmentCandidateUrls,
  assertDecisionPrepared,
  buildQuestionReferences,
  readQuestionReferenceInputs,
  recheckQuestionLinks,
  verifyQuestionReferences,
} from "../../../scripts/prepkit-seed/question-references";

const load = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const clone = <T>(value: T): T => structuredClone(value);
const approvalFile = load("data/prepkit-seed/question-approvals.json");
const stored = load("data/prepkit-seed/question-references.json");
const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");

let inputs: QuestionReferenceInputs;

async function rejectsWith(changed: QuestionReferenceInputs, code: string) {
  await expect(buildQuestionReferences(changed)).rejects.toMatchObject({
    code,
  });
}

beforeAll(async () => {
  inputs = await readQuestionReferenceInputs();
});

describe("prompt 06 question-reference field and evidence boundary", () => {
  it("keeps source and prepared question data inside the approved metadata allowlist", async () => {
    const result = await buildQuestionReferences(inputs);
    const forbidden = [
      "body",
      "description",
      "statement",
      "solution",
      "explanation",
      "neetcodeOrder",
      "leetcodeBody",
    ];

    expect(result.sources).toHaveLength(2);
    for (const source of result.sources)
      expect(source.allowedFields).toEqual([
        "title",
        "topicId",
        "patternId",
        "difficulty",
        "listMemberships",
        "externalUrl",
      ]);
    for (const question of result.questions) {
      expect(question.url).toMatch(/^https:\/\/leetcode\.com\/problems\//);
      for (const field of forbidden) expect(question).not.toHaveProperty(field);
    }
  });

  it("merges canonical duplicates with evidence and stages unverified D2 records without writing its artifact", async () => {
    const before = readFileSync(
      "data/prepkit-seed/question-references.json",
      "utf8",
    );
    const result = await buildQuestionReferences(inputs);
    const duplicate = result.questions.find(
      (question) => question.duplicates.length > 0,
    );

    expect(result.summary).toMatchObject({
      manifestRecords: 225,
      canonicalQuestions: 167,
      duplicateReferencesMerged: 58,
      approvedBaseline: 103,
      approveUnderDecision: 0,
      stagedUnverifiedLink: 22,
      pendingOwnerDecision: 42,
      blockedBrokenLink: 0,
      stagedAmendmentCandidates: 9,
      baselinePublic: 103,
      newVerifiedPublic: 0,
      preparedPublic: 103,
      linkStatus: { healthy: 0, moved: 0, broken: 0, unverified: 176 },
    });
    expect(result.shortfall).toMatchObject({
      decision: "OD-3X-03",
      before: 103,
      floor: 309,
      baselinePublic: 103,
      newVerifiedPublic: 0,
      countedTowardFloor: 103,
      shortfall: 206,
      maximumFromClearedSources: 176,
      shortfallAtMaximum: 133,
      amendment: {
        sourceCommit: "e1d28e8886c0b6ff3e50da991ce0e895134ddc59",
        files: 12,
        rejectedFiles: 7,
        stagedCandidates: 9,
      },
    });
    expect(
      result.stagedCandidates.every(
        (candidate) =>
          candidate.resolution === "staged-amendment-candidate" &&
          candidate.link.status !== "healthy",
      ),
    ).toBe(true);
    expect(duplicate?.duplicates[0]?.evidence).toContain(
      "Same canonical URL and LeetCode slug",
    );
    expect(duplicate?.listMembershipsAcrossSources.length).toBeGreaterThan(1);
    expect(
      result.questions.filter(
        (question) => question.resolution === "staged-unverified-link",
      ),
    ).toHaveLength(22);
    expect(
      readFileSync("data/prepkit-seed/question-references.json", "utf8"),
    ).toBe(before);
  });

  it("records only evidenced associations and reproduces the checked-in topic and language coverage", async () => {
    const result = await buildQuestionReferences(inputs);

    expect(
      result.questions.every((question) => !question.languages.length),
    ).toBe(true);
    expect(
      result.questions.every((question) => !question.companies.length),
    ).toBe(true);
    expect(
      result.questions
        .flatMap((question) => question.relatedListings)
        .every((relation) => relation.basis.length >= 10),
    ).toBe(true);
    expect(result.coverage).toEqual(stored.coverage);
    expect(
      result.coverage.topics
        .filter((topic) => topic.meetsMinimum)
        .map((topic) => [topic.id, topic.preparedPublic]),
    ).toEqual([
      ["arrays", 19],
      ["binary-search", 9],
      ["dynamic-programming", 23],
      ["graphs", 24],
      ["trees", 20],
    ]);
    expect(
      result.coverage.languages.every(
        (language) =>
          language.evidencedQuestions === 0 && language.gapToMinimum === 8,
      ),
    ).toBe(true);
  });

  it("fails closed for unreviewed sources, changed recordings, ambiguous owners and unknown groups", async () => {
    const source = clone(inputs);
    (
      source.manifest as {
        entries: Array<{ kind: string; sourceId: string }>;
      }
    ).entries.find((entry) => entry.kind === "question")!.sourceId =
      "system-design-primer";
    await rejectsWith(source, "question-source-not-cleared");

    const mismatch = clone(inputs);
    (
      mismatch.manifest as {
        entries: Array<{ kind: string; title: string }>;
      }
    ).entries.find((entry) => entry.kind === "question")!.title += " changed";
    await rejectsWith(mismatch, "question-references-input-mismatch");

    const ambiguous = clone(inputs);
    const duplicateBaseline = (
      ambiguous.baseline as {
        entries: Array<{ sourceId: string; sourceKey: string; group: string }>;
      }
    ).entries.find((entry) => entry.group === "duplicate-reference");
    expect(duplicateBaseline?.group).toBe("duplicate-reference");
    duplicateBaseline!.group = "pending";
    await rejectsWith(ambiguous, "question-canonical-ambiguous");

    const unknown = clone(inputs);
    (
      unknown.baseline as { entries: Array<{ kind: string; group: string }> }
    ).entries.find(
      (entry) =>
        entry.kind === "question" && entry.group === "historical-approved",
    )!.group = "unexpected";
    await rejectsWith(unknown, "question-baseline-group");
  });

  it("rejects related listings that are missing or do not carry the recorded topic", async () => {
    const untagged = clone(inputs);
    const listings = untagged.approvedListings as Array<{
      kind: string;
      data: { slug: string; tags: string[] };
    }>;
    listings.find(
      (entry) => entry.data?.slug === "array-cheatsheet-for-coding-interviews",
    )!.data.tags = [];
    await rejectsWith(untagged, "question-relation-listing-unreviewed");

    const missing = clone(inputs);
    const roadmap = (
      missing.roadmapDefinitions as {
        roadmaps: Array<{
          slug: string;
          nodes: Array<{
            key: string;
            targets: Array<{ kind: string; slug: string }>;
          }>;
        }>;
      }
    ).roadmaps.find((entry) => entry.slug === "grind-75-by-topic")!;
    roadmap.nodes
      .find((node) => node.key === "topic-array")!
      .targets.unshift({ kind: "listing", slug: "missing-reviewed-listing" });
    await rejectsWith(missing, "question-relation-listing-missing");
  });
});

describe("prompt 06 question-reference replay guards", () => {
  it("detects stale plans for every hash-bound input while allowing approved-listing timestamp replay", async () => {
    for (const inputName of [
      "manifest",
      "amendments",
      "baseline",
      "approvals",
      "roadmapDefinitions",
      "linkRecheck",
      "relations",
      "plan",
    ]) {
      const changed = clone(inputs);
      changed.hashes[inputName] = "f".repeat(64);
      await expect(
        verifyQuestionReferences(stored, changed),
      ).rejects.toMatchObject({ code: "question-references-stale" });
    }

    const timestampReplay = clone(inputs);
    for (const entry of timestampReplay.approvedListings as Array<{
      evidence?: { reviewedAt?: string };
    }>)
      if (entry.evidence?.reviewedAt)
        entry.evidence.reviewedAt = "2030-01-01T00:00:00.000Z";
    await expect(
      verifyQuestionReferences(stored, timestampReplay),
    ).resolves.toEqual(stored);
  });

  it("refuses D2 while its links are unverified, accepts a fresh verified plan, then rejects every decision mismatch", () => {
    expect(() =>
      assertDecisionPrepared(stored, approvalFile, "grind-75-2026-10-02"),
    ).toThrowError(
      expect.objectContaining({
        code: "question-references-decision-mismatch",
      }),
    );
    const verified = clone(stored);
    for (const question of verified.questions)
      if (question.resolution === "staged-unverified-link") {
        question.resolution = "approve-under-decision";
        question.decision = "grind-75-2026-10-02";
        question.link.status = "healthy";
        question.link.checkedAt = "2026-10-05T00:00:00.000Z";
      }
    const now = new Date("2026-10-06T00:00:00.000Z");
    expect(() =>
      assertDecisionPrepared(
        verified,
        approvalFile,
        "grind-75-2026-10-02",
        now,
      ),
    ).not.toThrow();
    expect(() =>
      assertDecisionPrepared(
        verified,
        approvalFile,
        "grind-75-2026-10-02",
        new Date(
          Date.parse("2026-10-05T00:00:00.000Z") +
            QUESTION_LINK_FRESHNESS_DAYS * 86400000,
        ),
      ),
    ).not.toThrow();
    expect(() =>
      assertDecisionPrepared(
        verified,
        approvalFile,
        "grind-75-2026-10-02",
        new Date("2026-11-05T00:00:01.000Z"),
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "question-references-decision-mismatch",
      }),
    );
    expect(() =>
      assertDecisionPrepared(
        verified,
        approvalFile,
        "grind-75-2026-10-02",
        new Date("2026-10-04T23:59:59.999Z"),
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "question-references-decision-mismatch",
      }),
    );
    expect(() =>
      assertDecisionPrepared(stored, approvalFile, "missing-decision"),
    ).toThrowError(
      expect.objectContaining({ code: "approval-decision-missing" }),
    );

    for (const mutate of [
      (references: typeof stored) => {
        references.questions.find(
          (question: { decision: string | null }) =>
            question.decision === "grind-75-2026-10-02",
        ).owner.contentHash = "0".repeat(64);
      },
      (references: typeof stored) => {
        references.questions.find(
          (question: { decision: string | null }) =>
            question.decision === "grind-75-2026-10-02",
        ).url = "https://leetcode.com/problems/changed/";
      },
      (references: typeof stored) => {
        references.questions.find(
          (question: { decision: string | null }) =>
            question.decision === "grind-75-2026-10-02",
        ).link.status = "unverified";
      },
      (references: typeof stored) => {
        references.questions.find(
          (question: { resolution: string }) =>
            question.resolution === "approve-under-decision",
        ).resolution = "pending-owner-decision";
      },
      (references: typeof stored) => {
        references.questions.find(
          (question: { decision: string | null }) =>
            question.decision === "grind-75-2026-10-02",
        ).resolution = "blocked-broken-link";
      },
    ]) {
      const references = clone(verified);
      mutate(references);
      expect(() =>
        assertDecisionPrepared(
          references,
          approvalFile,
          "grind-75-2026-10-02",
          now,
        ),
      ).toThrowError(
        expect.objectContaining({
          code: "question-references-decision-mismatch",
        }),
      );
    }
  });

  it("checks each URL sequentially, adds a body-discarding GET only when HEAD is refused, and refuses URL rewrites", async () => {
    let active = 0;
    let maximumActive = 0;
    const calls: Array<[string, string]> = [];
    const fixed = new Date("2026-10-05T12:00:00.000Z");
    const statuses = ["healthy", "moved", "broken", "unverified"] as const;
    const codes = { healthy: 200, moved: 301, broken: 404, unverified: 403 };
    let urlIndex = -1;
    const result = await recheckQuestionLinks(inputs.manifest, {
      delayMs: 0,
      now: () => fixed,
      candidates: ["https://leetcode.com/problems/sqrtx/"],
      check: async (url, _sourceId, method) => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        if (method === "HEAD") urlIndex += 1;
        calls.push([url, method]);
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 1));
        // HEAD cycles through every status; GET always succeeds.
        const status =
          method === "GET" ? "healthy" : statuses[urlIndex % statuses.length]!;
        active -= 1;
        return {
          url,
          checkedAt: fixed,
          status,
          httpStatus: codes[status],
          reviewRequired: status !== "healthy",
        };
      },
    });

    expect(result).toMatchObject({
      version: 2,
      decision: "OD-3X-03",
      method: "guarded-head-then-get-discard-body",
      checkedAt: fixed.toISOString(),
    });
    expect(result.links).toHaveLength(168);
    expect(maximumActive).toBe(1);
    const heads = calls.filter(([, method]) => method === "HEAD");
    expect(heads.map(([url]) => url)).toEqual(
      [...heads.map(([url]) => url)].sort(),
    );
    for (const link of result.links) {
      const head = link.attempts[0]!;
      expect(head.method).toBe("HEAD");
      if (head.status === "healthy" || head.status === "broken")
        expect(link.attempts).toHaveLength(1);
      else
        expect(link.attempts.map((attempt) => attempt.method)).toEqual([
          "HEAD",
          "GET-discard-body",
        ]);
      expect(link.status).toBe(link.attempts.at(-1)!.status);
    }

    const verifiedInputs = clone(inputs);
    const d2Link = (
      verifiedInputs.linkRecheck as {
        links: Array<{ url: string; status: string; httpStatus: number }>;
      }
    ).links.find(
      (link) => link.url === "https://leetcode.com/problems/add-binary/",
    )!;
    d2Link.status = "healthy";
    d2Link.httpStatus = 200;
    const verified = await buildQuestionReferences(verifiedInputs);
    expect(verified.summary).toMatchObject({
      approveUnderDecision: 1,
      stagedUnverifiedLink: 21,
      newVerifiedPublic: 1,
      preparedPublic: 104,
    });
    d2Link.status = "broken";
    d2Link.httpStatus = 404;
    const blocked = await buildQuestionReferences(verifiedInputs);
    expect(blocked.summary).toMatchObject({
      stagedUnverifiedLink: 21,
      blockedBrokenLink: 1,
      preparedPublic: 103,
    });
    expect(blocked.shortfall.shortfall).toBe(206);

    await expect(
      recheckQuestionLinks(inputs.manifest, {
        delayMs: 0,
        now: () => fixed,
        check: async (url) => ({
          url: `${url}?changed=1`,
          checkedAt: fixed,
          status: "moved",
          httpStatus: 301,
          reviewRequired: true,
        }),
      }),
    ).rejects.toMatchObject({ code: "question-link-canonical-changed" });
  });

  it("runs the checked-in reference verifier twice with identical output", async () => {
    const first = await verifyQuestionReferences(stored, inputs);
    const second = await verifyQuestionReferences(stored, inputs);
    expect(second).toEqual(first);
    expect(second.summary.preparedPublic).toBe(103);
  });

  it("routes the question-references-verify CLI without a network or database", () => {
    const run = () =>
      execFileSync(
        process.execPath,
        [
          "scripts/run-prepkit-ingestion.mjs",
          "scripts/prepkit-seed/cli.ts",
          "question-references-verify",
        ],
        {
          cwd: process.cwd(),
          env: { ...process.env, TZ: "UTC" },
          encoding: "utf8",
        },
      ).trim();

    const first = run();
    expect(JSON.parse(first)).toMatchObject({
      canonicalQuestions: 167,
      duplicateReferencesMerged: 58,
      preparedPublic: 103,
    });
    expect(run()).toBe(first);
  });

  it("reports staged roadmap targets separately and still fails for an unknown target", () => {
    const repository = process.cwd();
    const temp = mkdtempSync(join(tmpdir(), "qref07-roadmap-"));
    const run = (approved?: string) =>
      spawnSync(
        process.execPath,
        [
          "scripts/run-prepkit-ingestion.mjs",
          "scripts/prepkit-seed/cli.ts",
          "roadmap-seed-verify",
          ...(approved ? [`--approved=${approved}`] : []),
        ],
        {
          cwd: repository,
          env: { ...process.env, TZ: "UTC" },
          encoding: "utf8",
        },
      );
    try {
      const checked = run();
      expect(checked.status).toBe(0);
      const report = JSON.parse(checked.stdout);
      expect(report.unknownTargets).toEqual([]);
      expect(report.stagedQuestionTargets).toHaveLength(27);
      expect(report.stagedQuestionTargets).toContain(
        "grind-75-by-topic/topic-binary:add-binary",
      );
      expect(report.stagedQuestionTargets).toContain(
        "system-design-deep-dive/cache:lru-cache",
      );

      const approved = load("data/prepkit-seed/approved.json");
      const missingSlug =
        "data-structures-and-algorithms-study-cheatsheets-for-coding-interviews";
      const changed = join(temp, "approved.json");
      writeFileSync(
        changed,
        JSON.stringify(
          approved.filter(
            (record: { data: { slug: string } }) =>
              record.data.slug !== missingSlug,
          ),
        ),
      );
      const failed = run(changed);
      expect(failed.status).toBe(1);
      const failure = JSON.parse(failed.stdout);
      expect(failure.stagedQuestionTargets).toEqual(
        report.stagedQuestionTargets,
      );
      expect(failure.unknownTargets).toContain(
        `grind-75-by-topic/root:${missingSlug}`,
      );
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }, 60_000);

  it("fails closed on amendment pin, license and file drift while reading only approved sections", async () => {
    const amendments = load("data/prepkit-seed/question-path-amendments.json");
    const manifest = load("data/prepkit-seed/repository-catalog.json");
    const known = manifest.entries.find(
      (entry: { kind: string }) => entry.kind === "question",
    ).url as string;
    const pinned = structuredClone(amendments);
    pinned.sourceCommit = "0".repeat(40);
    await expect(
      amendmentCandidateUrls(inputs.recordings, pinned, manifest),
    ).rejects.toMatchObject({ code: "question-amendment-pin" });

    const temp = mkdtempSync(join(tmpdir(), "qref07-amendment-"));
    try {
      const sourceRoot = join(
        inputs.recordings,
        amendments.sourceId,
        amendments.sourceCommit,
      );
      const copiedRoot = join(
        temp,
        amendments.sourceId,
        amendments.sourceCommit,
      );
      cpSync(sourceRoot, copiedRoot, { recursive: true });

      writeFileSync(join(copiedRoot, "files", amendments.licensePath), "drift");
      await expect(
        amendmentCandidateUrls(temp, amendments, manifest),
      ).rejects.toMatchObject({ code: "question-amendment-license" });
      cpSync(
        join(sourceRoot, "files", amendments.licensePath),
        join(copiedRoot, "files", amendments.licensePath),
      );

      const first = amendments.files[0] as { path: string; sha256: string };
      const firstPath = join(copiedRoot, "files", first.path);
      const original = readFileSync(firstPath, "utf8");
      writeFileSync(firstPath, `${original}\n`);
      await expect(
        amendmentCandidateUrls(temp, amendments, manifest),
      ).rejects.toMatchObject({ code: "question-amendment-file" });

      const scoped = structuredClone(amendments);
      const scopedBody = `${original}\n## Further reading\n- [Outside scope](https://leetcode.com/problems/qref07-outside/)\n\n## Essential questions\n- [Already cleared](${known})\n- [Reviewed candidate](https://leetcode.com/problems/qref07-reviewed/)\n`;
      writeFileSync(firstPath, scopedBody);
      scoped.files[0].sha256 = sha256(scopedBody);
      const candidates = await amendmentCandidateUrls(temp, scoped, manifest);
      expect(candidates).toContain(
        "https://leetcode.com/problems/qref07-reviewed/",
      );
      expect(candidates).not.toContain(
        "https://leetcode.com/problems/qref07-outside/",
      );
      expect(candidates).not.toContain(known);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("routes the question-references CLI in an isolated filesystem without touching the checked-in plan", () => {
    const repository = process.cwd();
    const temp = mkdtempSync(join(tmpdir(), "qref07-cli-"));
    const before = readFileSync(
      join(repository, "data/prepkit-seed/question-references.json"),
      "utf8",
    );
    try {
      mkdirSync(join(temp, "data"));
      cpSync(
        join(repository, "data/prepkit-seed"),
        join(temp, "data/prepkit-seed"),
        { recursive: true },
      );
      for (const directory of ["scripts", "src", "docs", "node_modules"])
        symlinkSync(join(repository, directory), join(temp, directory), "dir");
      const output = execFileSync(
        process.execPath,
        [
          resolve(repository, "scripts/run-prepkit-ingestion.mjs"),
          "scripts/prepkit-seed/cli.ts",
          "question-references",
        ],
        { cwd: temp, env: { ...process.env, TZ: "UTC" }, encoding: "utf8" },
      ).trim();
      expect(JSON.parse(output)).toMatchObject({
        canonicalQuestions: 167,
        preparedPublic: 103,
      });
      expect(
        JSON.parse(
          readFileSync(
            join(temp, "data/prepkit-seed/question-references.json"),
            "utf8",
          ),
        ).summary,
      ).toEqual(JSON.parse(output));
      expect(
        readFileSync(
          join(repository, "data/prepkit-seed/question-references.json"),
          "utf8",
        ),
      ).toBe(before);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("prompt 06 localized pattern guide fixtures", () => {
  it("contains all three PrepKit-authored guide fields for all 18 patterns in eight locales", () => {
    const locales = ["en", "es", "fr", "de", "ar", "ru", "zh", "ja"];
    const patterns = Object.keys(
      load("messages/en.json").prepkit.questionPatternGuides,
    );
    expect(patterns).toHaveLength(18);
    for (const locale of locales) {
      const messages = load(`messages/${locale}.json`).prepkit;
      expect(Object.keys(messages.questionPatternGuides).sort()).toEqual(
        [...patterns].sort(),
      );
      expect(messages.detail.question.patternGuide.label).toContain("PrepKit");
      for (const pattern of patterns)
        expect(messages.questionPatternGuides[pattern]).toMatchObject({
          what: expect.any(String),
          when: expect.any(String),
          pitfalls: expect.any(String),
        });
    }
  });
});
