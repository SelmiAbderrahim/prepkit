import { describe, expect, it } from "vitest";

import { TOPIC_IDS } from "./registries";
import {
  SEARCH_SYNONYMS,
  analyzeSearchQuery,
  suggestSearchQuery,
  trigramSimilarity,
} from "./search-synonyms";

describe("curated search synonyms (prompt 61 P3.9)", () => {
  it("uses unique ids, lowercase aliases and registered topics", () => {
    const ids = SEARCH_SYNONYMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const synonym of SEARCH_SYNONYMS) {
      for (const alias of synonym.aliases)
        expect(alias).toBe(alias.toLowerCase());
      for (const topic of synonym.topics)
        expect(TOPIC_IDS as readonly string[]).toContain(topic);
      for (const group of synonym.terms)
        for (const term of group) expect(term).toMatch(/^[a-z0-9]+$/);
    }
  });

  it.each([
    ["dp", "dynamic-programming"],
    ["DP", "dynamic-programming"],
    ["ds&a", "data-structures-algorithms"],
    ["DS & A", "data-structures-algorithms"],
    ["programación dinámica", "dynamic-programming"],
    ["动态规划", "dynamic-programming"],
    ["binary search", "binary-search"],
    ["priority queue", "heaps"],
    ["bfs", "graphs"],
    // Prompt 62 P1-25: spelling variants of common searches.
    ["rate limit", "rate-limiting"],
    ["Rate limiter", "rate-limiting"],
    ["rate-limiting", "rate-limiting"],
    ["throttling", "rate-limiting"],
    ["system design", "system-design"],
    ["system-design", "system-design"],
    ["システム設計", "system-design"],
    ["two sum", "two-sum"],
    ["two-sum", "two-sum"],
    ["Two_Sum", "two-sum"],
  ])("recognizes %j as %s", (query, id) => {
    const result = analyzeSearchQuery(query);
    expect(result.synonyms.map((item) => item.id)).toEqual([id]);
    expect(result.skillIntent).toBe(true);
    expect(result.tokens).toEqual([]);
  });

  it("matches whole words only and keeps the rest of the query", () => {
    expect(analyzeSearchQuery("dpkg tutorial").synonyms).toEqual([]);
    const mixed = analyzeSearchQuery("dp knapsack");
    expect(mixed.synonyms.map((item) => item.id)).toEqual([
      "dynamic-programming",
    ]);
    expect(mixed.tokens).toEqual(["knapsack"]);
  });

  it("detects book intent and drops book words from matching", () => {
    expect(analyzeSearchQuery("dynamic programming book")).toMatchObject({
      bookIntent: true,
      skillIntent: true,
      tokens: [],
    });
    expect(analyzeSearchQuery("libro de algoritmos")).toMatchObject({
      bookIntent: true,
      tokens: ["de", "algoritmos"],
    });
    expect(analyzeSearchQuery("books").tokens).toEqual(["books"]);
    expect(analyzeSearchQuery("graphs").bookIntent).toBe(false);
  });

  it("bounds the token count", () => {
    expect(
      analyzeSearchQuery(
        Array.from({ length: 40 }, (_, i) => `w${i}`).join(" "),
      ).tokens,
    ).toHaveLength(20);
  });

  it("suggests a close curated spelling only for unknown queries", () => {
    expect(suggestSearchQuery("dynamc programing")).toBe("dynamic programming");
    expect(suggestSearchQuery("binary serch")).toBe("binary search");
    expect(suggestSearchQuery("dp")).toBeNull();
    expect(suggestSearchQuery("graphs")).toBeNull();
    expect(suggestSearchQuery("kubernetes operators")).toBeNull();
    expect(trigramSimilarity("abc", "abc")).toBe(1);
  });
});
