import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { locales } from "@/lib/seo/site";
import { retiredSearchParamTarget } from "./navigation";
import { LISTING_TYPE_IDS } from "./registries";
import { listingTypeLabelKey } from "./taxonomy-labels";

/**
 * Prompt 64 P1-8: every published listing card can show its type, its
 * source and its license. A card renders the type label, the source host,
 * and either the license, author and repository (derived) or the author
 * (original), so each approved seed record must carry those fields.
 */
type Listing = {
  slug: string;
  url: string;
  type: string;
  contentMode: "derived" | "original";
  license: string | null;
  sourceRepo: string | null;
  sourceCommit: string | null;
  attribution: { sourceUrl?: string; party?: string } | null;
};

const records = (
  JSON.parse(readFileSync("data/prepkit-seed/approved.json", "utf8")) as Array<{
    kind: string;
    data: Listing;
  }>
)
  .filter((entry) => entry.kind === "listing")
  .map((entry) => entry.data);

function lookup(catalog: unknown, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      catalog,
    );
}

const https = (value: string | undefined) => {
  try {
    return new URL(value ?? "").protocol === "https:";
  } catch {
    return false;
  }
};

describe("published listing cards (prompt 64 P1-8)", () => {
  it("covers the published catalog", () => {
    expect(records.length).toBeGreaterThan(800);
  });

  it("gives every card a known type with a label in every locale", () => {
    const missing = records.filter(
      (item) => !(LISTING_TYPE_IDS as readonly string[]).includes(item.type),
    );
    expect(missing.map((item) => `${item.slug}: ${item.type}`)).toEqual([]);
    for (const locale of locales) {
      const catalog = JSON.parse(
        readFileSync(`messages/${locale}.json`, "utf8"),
      ) as unknown;
      for (const type of new Set(records.map((item) => item.type)))
        expect(
          typeof lookup(catalog, listingTypeLabelKey(type)),
          `${locale} ${type}`,
        ).toBe("string");
    }
  });

  it("gives every card a source link and its license, author and repository", () => {
    const problems: string[] = [];
    for (const item of records) {
      const party = item.attribution?.party?.trim();
      if (!https(item.url)) problems.push(`${item.slug}: url`);
      if (!party) problems.push(`${item.slug}: author`);
      if (item.contentMode !== "derived") continue;
      if (!item.license) problems.push(`${item.slug}: license`);
      if (!item.sourceRepo) problems.push(`${item.slug}: repository`);
      if (!/^[0-9a-f]{40}$/.test(item.sourceCommit ?? ""))
        problems.push(`${item.slug}: commit`);
      if (!https(item.attribution?.sourceUrl))
        problems.push(`${item.slug}: source url`);
    }
    expect(problems).toEqual([]);
  });
});

describe("one subject parameter on /search (prompt 64 P1-8)", () => {
  it("moves category= into topic= and keeps everything else", () => {
    expect(
      retiredSearchParamTarget(
        "/en/search",
        "?category=algorithms&category=behavioral&q=x",
      ),
    ).toBe("/en/search?q=x&topic=algorithms&topic=behavioral");
    expect(
      retiredSearchParamTarget("/ar/search/", "?topic=trees&category=trees"),
    ).toBe("/ar/search?topic=trees");
    expect(retiredSearchParamTarget("/en/search", "?topic=trees")).toBeNull();
    expect(
      retiredSearchParamTarget("/en/categories/x", "?category=a"),
    ).toBeNull();
  });
});
