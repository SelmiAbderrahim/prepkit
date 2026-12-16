/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import {
  BACKFILL_REASON,
  BACKFILL_RUN,
  approvedBackfill,
  backfillEntry,
  backfillReviewHash,
} from "../../../scripts/prepkit-seed/listing-backfill";
import {
  backfillTarget,
  pipelineOwned,
} from "../../../scripts/prepkit-seed/listing-backfill-apply";
import { DIFFICULTY_CORRECTION_REASON } from "./catalog-corrections";

const commit = "a".repeat(40);
const tag = (id: string, line: number) => ({
  id,
  evidence: [
    {
      rule: "technique-heading",
      path: "src/algorithms/unique-paths/README.md",
      commit,
      fileSha256: "c".repeat(64),
      line,
      locator: id,
    },
  ],
});
/** Reviewed facts for one synthetic algorithm record. */
const facts = {
  publisher: null,
  type: null,
  difficulty: null,
  tags: [tag("backtracking", 5), tag("dynamic-programming", 9)],
  roles: [],
  languages: [],
};

describe("content-depth review binding", () => {
  const entry = backfillEntry.parse({
    sourceId: "javascript-algorithms",
    sourceKey: "readme:x",
    contentHash: "b".repeat(64),
    ...facts,
  });
  const file = (status: "pending" | "approved", reviewed?: string) => {
    const base = {
      rulesSha256: "a".repeat(64),
      overridesSha256: "d".repeat(64),
      entries: [entry],
    };
    const hash = backfillReviewHash(base);
    return {
      version: 1,
      run: BACKFILL_RUN,
      ...base,
      reviewHash: hash,
      review: {
        status,
        reviewedHash: reviewed ?? (status === "approved" ? hash : null),
        reviewedAt: status === "approved" ? "2026-12-10T00:00:00.000Z" : null,
        reason: "Synthetic exact-hash review",
      },
    };
  };

  it("applies only an exactly reviewed, untampered file", () => {
    expect(approvedBackfill(null)).toBeNull();
    expect(approvedBackfill(file("pending"))).toBeNull();
    expect(approvedBackfill(file("approved"))?.entries).toHaveLength(1);
    expect(() => approvedBackfill(file("approved", "e".repeat(64)))).toThrow(
      "catalog-backfill-review-required",
    );
    const tampered = file("approved");
    tampered.entries = [{ ...entry, tags: [] }];
    expect(() => approvedBackfill(tampered)).toThrow(
      "catalog-backfill-hash-mismatch",
    );
  });
});

describe("content-depth import target", () => {
  const joins = {
    categories: ["algorithms"],
    tags: ["strings"],
    roles: [],
    languages: ["javascript"],
  };
  const entry = backfillEntry.parse({
    sourceId: "s",
    sourceKey: "k",
    contentHash: "b".repeat(64),
    ...facts,
    publisher: {
      value: "Reviewed Publisher",
      evidence: [
        {
          rule: "fpb-entry-credit",
          path: "p.md",
          commit,
          fileSha256: null,
          line: 1,
          locator: "credit:x",
        },
      ],
    },
  });

  it("turns an importer default into unknown and never guesses a level", () => {
    expect(
      backfillTarget(
        { type: "resource", publisher: null, difficulty: "medium" },
        joins,
        undefined,
      ),
    ).toEqual({
      type: "resource",
      publisher: null,
      difficulty: "unknown",
      tags: ["strings"],
      roles: [],
      languages: ["javascript"],
    });
  });

  it("adds reviewed facts without overwriting a different recorded publisher", () => {
    const target = backfillTarget(
      { type: "resource", publisher: null, difficulty: "unknown" },
      joins,
      entry,
    );
    expect(target.publisher).toBe("Reviewed Publisher");
    expect(target.tags).toEqual([
      "backtracking",
      "dynamic-programming",
      "strings",
    ]);
    expect(
      backfillTarget(
        { type: "resource", publisher: "Editor Choice", difficulty: "unknown" },
        joins,
        entry,
      ).publisher,
    ).toBe("Editor Choice");
  });

  it("treats only pipeline audit reasons as pipeline-owned", () => {
    expect(
      pipelineOwned(
        [
          "operator bulk approval 2026-10-01",
          DIFFICULTY_CORRECTION_REASON,
          BACKFILL_REASON,
          "Reviewed PrepKit editorial: OD-3X-01: reviewed pinned heading",
          "Catalog review reason",
        ],
        "Catalog review reason",
      ),
    ).toBe(true);
    expect(
      pipelineOwned(["Editor set the level"], "Catalog review reason"),
    ).toBe(false);
  });
});
