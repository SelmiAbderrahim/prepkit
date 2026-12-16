import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildQuestionReferences,
  readQuestionReferenceInputs,
} from "../../../scripts/prepkit-seed/question-references";
import {
  type ValueInputs,
  buildValueLayer,
} from "../../../scripts/prepkit-seed/value-layer";
import { canonicalEditorialJson } from "./listing-editorial";

let input: ValueInputs;
let companySelections: NonNullable<ValueInputs["companySelections"]>;
let companyRevisions: NonNullable<ValueInputs["companyRevisions"]>;
beforeAll(async () => {
  const read = async (name: string) =>
    JSON.parse(await readFile(`data/prepkit-seed/${name}.json`, "utf8"));
  // Content-depth 2026-12-10: the export carries the 2026-12-10 link checks,
  // which lie after this fixed evaluation time. Ordering needs both the link
  // check and the editorial review inside one 30-day window, so this test
  // copy pins every link check to the editorial review era.
  const approved = (await read("approved")) as Array<{
    evidence: { linkCheckedAt: string };
  }>;
  for (const record of approved)
    record.evidence.linkCheckedAt = "2026-10-04T12:00:00.000Z";
  input = {
    approved,
    manifest: await read("repository-catalog"),
    editorial: await read("listing-editorial"),
    roadmaps: await read("roadmap-definitions"),
    pages: await read("launch-pages"),
    questions: await buildQuestionReferences(
      await readQuestionReferenceInputs(),
    ),
    inputSha256: {},
    evaluatedAt: "2026-10-05T12:00:00.000Z",
  };
  companySelections = await read("company-study-selections");
  companyRevisions = await read("company-policy-revisions");
}, 30000);

describe("prepared editorial value layer", () => {
  it("has evidence for every endpoint and no self links or guessed company links", () => {
    const result = buildValueLayer(input);
    expect(result.links.length).toBeGreaterThan(0);
    for (const edge of result.links) {
      expect(result.entityEvidence).toHaveProperty(edge.from);
      expect(result.entityEvidence).toHaveProperty(edge.to);
      expect(edge.from).not.toBe(edge.to);
      expect(edge.basis.length).toBeGreaterThan(0);
      expect(`${edge.from}|${edge.to}`).not.toContain("company:");
    }
    expect(result.gaps.some((gap) => gap.entity === "companies")).toBe(true);
    expect(result.productionMutated).toBe(false);
    expect(result.publicationStatus).toBe("prepared-only");
  });

  it("records all best candidates and only starts with a resource selected for that audience", () => {
    const result = buildValueLayer(input);
    const pages = input.pages as Array<{ family: string; id: string }>;
    expect(result.bestResources.map((p) => p.pageId)).toEqual(
      pages
        .filter((p) => p.family === "best")
        .map((p) => p.id)
        .sort(),
    );
    for (const page of result.bestResources) {
      expect(page.audiences.map((a) => a.level)).toEqual([
        "early-career",
        "mid-level",
        "senior",
      ]);
      for (const audience of page.audiences) {
        expect(audience.startHere).toBe(audience.ordered[0]?.slug ?? null);
        expect(new Set(audience.ordered.map((r) => r.slug)).size).toBe(
          audience.ordered.length,
        );
      }
    }
    expect(result.rules["start-here"]).toContain(
      "prefer an explicit page selection over a facet match",
    );
    expect(result.rules["start-here"]).toContain("Slug breaks ties");
  });

  it("does not infer an audience from difficulty when no editorial exists", () => {
    const result = buildValueLayer({
      ...input,
      editorial: { version: 1, entries: [] },
    });
    expect(
      result.bestResources.every((p) =>
        p.audiences.every((a) => a.startHere === null),
      ),
    ).toBe(true);
    expect(result.bestResources.some((p) => p.excluded.length > 0)).toBe(true);
  });

  it("expires study ordering and rejects future verification dates", () => {
    for (const evaluatedAt of [
      "2027-01-01T00:00:00.000Z",
      "2020-01-01T00:00:00.000Z",
    ]) {
      const result = buildValueLayer({ ...input, evaluatedAt });
      expect(
        result.bestResources.every((p) =>
          p.audiences.every((a) => a.startHere === null),
        ),
      ).toBe(true);
    }
  });

  it("fails closed on stale source bindings and duplicate reviewed identities", () => {
    const editorial = structuredClone(input.editorial) as {
      entries: Array<{ contentHash: string }>;
    };
    editorial.entries[0]!.contentHash = "0".repeat(64);
    expect(() => buildValueLayer({ ...input, editorial })).toThrow(
      "value-editorial-binding:",
    );
    const duplicate = structuredClone(input.editorial) as {
      entries: unknown[];
    };
    duplicate.entries.push(duplicate.entries[0]);
    expect(() => buildValueLayer({ ...input, editorial: duplicate })).toThrow(
      "value-duplicate-editorial:",
    );
  });

  it("rejects unsupported audience levels and leaves an unmapped best page empty", () => {
    const editorial = structuredClone(input.editorial) as {
      entries: Array<{ editorial: { levels: string[] } }>;
    };
    editorial.entries[0]!.editorial.levels = ["principal"];
    expect(() => buildValueLayer({ ...input, editorial })).toThrow();

    const pages = [
      ...(input.pages as unknown[]),
      { id: "best-no-reviewed-candidate", family: "best" },
    ];
    const result = buildValueLayer({ ...input, pages });
    expect(
      result.bestResources.find(
        (page) => page.pageId === "best-no-reviewed-candidate",
      ),
    ).toMatchObject({
      audiences: [
        { startHere: null, ordered: [] },
        { startHere: null, ordered: [] },
        { startHere: null, ordered: [] },
      ],
    });
  });

  it("consumes hash-bound withdrawals before audience ordering", () => {
    const first = buildValueLayer(input);
    const candidate = first.bestResources
      .flatMap((page) => page.audiences)
      .flatMap((audience) => audience.ordered)[0];
    expect(candidate).toBeDefined();
    const approved = (
      input.approved as Array<{
        kind: string;
        data: { slug: string; sourceRepo: string; url: string };
      }>
    ).find(
      (row) => row.kind === "listing" && row.data.slug === candidate?.slug,
    );
    const source = (
      input.manifest as {
        entries: Array<{ sourceId: string; sourceKey: string; url: string }>;
      }
    ).entries.find(
      (row) =>
        row.sourceId === approved?.data.sourceRepo &&
        row.url === approved?.data.url,
    );
    const withdrawn = `${source?.sourceId}:${source?.sourceKey}`;
    const result = buildValueLayer({ ...input, withdrawn: [withdrawn] });
    expect(
      result.bestResources
        .flatMap((page) => page.audiences)
        .flatMap((audience) => audience.ordered)
        .some((row) => row.slug === candidate?.slug),
    ).toBe(false);
  });

  it("accepts only company selections bound to the recorded stage and endpoints", () => {
    const result = buildValueLayer({
      ...input,
      companySelections,
      companyRevisions,
    });
    expect(
      result.links.filter((edge) => edge.from === "company:canonical"),
    ).toHaveLength(2);
    expect(result.entityEvidence).toHaveProperty("company:canonical");
    expect(result.gaps.some((gap) => gap.entity === "companies")).toBe(false);

    const stale = structuredClone(companySelections);
    stale.entries[0]!.contentHash = `sha256:${"0".repeat(64)}`;
    expect(() =>
      buildValueLayer({
        ...input,
        companySelections: stale,
        companyRevisions,
      }),
    ).toThrow("value-company-binding");
  });

  it("rejects changed factual evidence rather than silently using the new fields", () => {
    const approved = structuredClone(input.approved) as Array<{
      evidence: { sourceFacts: unknown };
    }>;
    approved[0]!.evidence.sourceFacts = { altered: true };
    expect(() => buildValueLayer({ ...input, approved })).toThrow(
      "value-evidence-integrity:",
    );
  });

  it("uses a stable slug tie-breaker independent of input record order", () => {
    const first = buildValueLayer(input);
    const second = buildValueLayer({
      ...input,
      approved: [...(input.approved as unknown[])].reverse(),
    });
    expect(canonicalEditorialJson(second)).toBe(canonicalEditorialJson(first));
  });
});
