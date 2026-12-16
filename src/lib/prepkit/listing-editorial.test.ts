import { describe, expect, it } from "vitest";

import { editorialFile } from "../../../scripts/prepkit-seed/editorial";
import {
  EDITORIAL_LOCALES,
  EDITORIAL_MAX_CHARS,
  canonicalEditorialJson,
  currentEditorial,
  editorialSearchText,
  listingEditorial,
} from "./listing-editorial";

const hash = "a".repeat(64);
const copy = (locale: string) => ({
  summary: `Summary for ${locale}: explains how to structure a behavioral answer from a real project.`,
  coverage: ["Situation, task, action and result", "A worked conflict story"],
  practice: "Write two stories from your own experience and say them aloud.",
  limitations: "Not tied to any employer process.",
  access: "Free web page in English.",
});
const sampleEditorial = () => ({
  version: 1 as const,
  reviewedAt: "2026-10-02T09:00:00.000Z",
  sourceContentHash: hash,
  levels: ["senior", "early-career"] as const,
  format: "guide" as const,
  locales: Object.fromEntries(EDITORIAL_LOCALES.map((l) => [l, copy(l)])),
  evidence: [
    {
      claim: "summary",
      path: "apps/website/contents/behavioral-interview.md",
      sha256: "b".repeat(64),
      locator: "front matter",
    },
  ],
});

describe("listing editorial contract (prompt 60)", () => {
  it("accepts complete eight-locale editorial and orders levels", () => {
    const parsed = listingEditorial.parse(sampleEditorial());
    expect(parsed.levels).toEqual(["early-career", "senior"]);
    expect(Object.keys(parsed.locales)).toEqual([...EDITORIAL_LOCALES]);
  });

  it("rejects a missing locale, markup, unknown fields and absolute evidence paths", () => {
    const missing = sampleEditorial();
    delete (missing.locales as Record<string, unknown>).ar;
    expect(listingEditorial.safeParse(missing).success).toBe(false);

    const markup = sampleEditorial();
    (markup.locales.en as { summary: string }).summary =
      "<script>alert(1)</script> padded summary text to pass the minimum length";
    expect(listingEditorial.safeParse(markup).success).toBe(false);

    expect(
      listingEditorial.safeParse({ ...sampleEditorial(), extra: true }).success,
    ).toBe(false);

    const traversal = sampleEditorial();
    traversal.evidence[0]!.path = "../secrets.md";
    expect(listingEditorial.safeParse(traversal).success).toBe(false);
  });

  it("enforces the per-locale 2,000-character ceiling without truncating", () => {
    const long = sampleEditorial();
    (long.locales.de as { coverage: string[] }).coverage = Array.from(
      { length: 6 },
      () => "x".repeat(280),
    );
    (long.locales.de as { practice: string }).practice = "y".repeat(600);
    const result = listingEditorial.safeParse(long);
    expect(result.success).toBe(false);
    expect(EDITORIAL_MAX_CHARS).toBe(2000);
  });

  it("shows editorial only while it is bound to the current source record", () => {
    const editorial = sampleEditorial();
    expect(currentEditorial(editorial, { contentHash: hash })).not.toBeNull();
    expect(
      currentEditorial(editorial, { contentHash: "c".repeat(64) }),
    ).toBeNull();
    expect(currentEditorial(editorial, { contentHash: null })).toBeNull();
    expect(currentEditorial({ bogus: true }, { contentHash: hash })).toBeNull();
  });

  it("indexes English summary and coverage and hashes independent of key order", () => {
    const parsed = listingEditorial.parse(sampleEditorial());
    expect(editorialSearchText(parsed)).toContain("worked conflict story");
    expect(editorialSearchText(null)).toBe("");
    const reordered = Object.fromEntries(Object.entries(parsed).reverse());
    expect(canonicalEditorialJson(reordered)).toBe(
      canonicalEditorialJson(parsed),
    );
  });

  it("validates prerequisites and brevity reasons, indexes English advice, and round-trips the editorial file", () => {
    const value = sampleEditorial();
    value.locales.en = {
      ...value.locales.en,
      prerequisites: ["Know one project well enough to discuss tradeoffs."],
    } as (typeof value.locales)["en"];
    const enriched = listingEditorial.parse({
      ...value,
      brevityReason:
        "The source covers one narrow technique, so a shorter review is enough.",
    });
    expect(editorialSearchText(enriched)).toContain(
      "Know one project well enough to discuss tradeoffs.",
    );
    const exported = JSON.stringify({
      version: 1,
      entries: [
        {
          sourceId: "tech-interview-handbook",
          sourceKey: "synthetic/editorial",
          contentHash: hash,
          competencies: ["star-structure"],
          dispositionReason: "Deterministic prompt 02 round-trip fixture.",
          editorial: enriched,
        },
      ],
    });
    expect(
      editorialFile.parse(JSON.parse(exported)).entries[0]?.editorial,
    ).toEqual(enriched);

    expect(
      listingEditorial.safeParse({
        ...enriched,
        brevityReason: "short",
      }).success,
    ).toBe(false);
    expect(
      listingEditorial.safeParse({
        ...enriched,
        locales: {
          ...enriched.locales,
          en: { ...enriched.locales.en, prerequisites: [] },
        },
      }).success,
    ).toBe(false);
    expect(
      listingEditorial.parse({
        ...enriched,
        brevityReason: null,
        locales: {
          ...enriched.locales,
          en: { ...enriched.locales.en, prerequisites: null },
        },
      }).locales.en.prerequisites,
    ).toBeNull();
  });
});
