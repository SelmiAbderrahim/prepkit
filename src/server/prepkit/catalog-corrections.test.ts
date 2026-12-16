import { describe, expect, it } from "vitest";

import { DERIVED_ROADMAP_ROLES } from "@/lib/prepkit/ingestion-parsers";
import { ROLE_IDS } from "@/lib/prepkit/registries";
import {
  DIFFICULTY_CORRECTION_REASON,
  onlyPipelineEvents,
  roadmapCorrectionReason,
} from "./catalog-corrections";

describe("catalog corrections", () => {
  it("treats only the seed and catalog pipeline reasons as automated", () => {
    expect(onlyPipelineEvents([])).toBe(true);
    expect(
      onlyPipelineEvents([
        "Reviewed repository-owned title, bounded metadata or prose, taxonomy, immutable source and license notice; destination returned HTTP 2xx.",
        "operator bulk approval 2026-10-01",
        "Prompt 60 review 2026-10-02: repository file read in full",
        "Reviewed PrepKit editorial (prompt 60): Short README.",
      ]),
    ).toBe(true);
    expect(
      onlyPipelineEvents([
        "operator bulk approval 2026-10-01",
        "Set the level to hard after review",
      ]),
    ).toBe(false);
    expect(onlyPipelineEvents(["operator bulk approval, set level"])).toBe(
      false,
    );
  });

  it("maps every derived roadmap source to a registered role and fits the audit reason limit", () => {
    for (const role of Object.values(DERIVED_ROADMAP_ROLES))
      expect(ROLE_IDS).toContain(role);
    expect(DERIVED_ROADMAP_ROLES["data-engineering-roadmap"]).toBe(
      "data-engineer",
    );
    for (const reason of [
      DIFFICULTY_CORRECTION_REASON,
      roadmapCorrectionReason("software-engineer", "data-engineer"),
    ])
      expect(reason.length).toBeLessThanOrEqual(500);
  });
});
