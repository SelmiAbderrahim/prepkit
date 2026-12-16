import { describe, expect, it } from "vitest";

import type { Locale } from "@/lib/i18n/config";
import {
  categories,
  difficultyLevels,
  languages,
  licenses,
  listingTypes,
  roles,
  sourceRepositories,
  topics,
} from "@/server/db/schema";
import { createCaller } from "../root";
import { resolveRegistryLabel } from "./registries";

const rowsByTable = new Map<object, unknown[]>([
  [
    categories,
    [
      {
        id: "algorithms",
        slug: "algorithms",
        nameKey: "prepkit.registries.categories.algorithms.name",
        descriptionKey: "prepkit.registries.categories.algorithms.description",
        parentId: null,
        sortOrder: 10,
      },
    ],
  ],
  [
    topics,
    [
      {
        id: "arrays",
        slug: "arrays",
        nameKey: "prepkit.registries.topics.arrays",
        sortOrder: 10,
      },
    ],
  ],
  [
    roles,
    [
      {
        id: "software-engineer",
        slug: "software-engineer",
        nameKey: "prepkit.registries.roles.software-engineer",
        sortOrder: 10,
      },
    ],
  ],
  [
    languages,
    [
      {
        id: "javascript",
        slug: "javascript",
        nameKey: "prepkit.registries.languages.javascript",
        sortOrder: 10,
      },
    ],
  ],
  [
    difficultyLevels,
    [
      {
        id: "easy",
        slug: "easy",
        nameKey: "prepkit.registries.difficultyLevels.easy",
        sortOrder: 10,
      },
    ],
  ],
  [
    listingTypes,
    [
      {
        id: "resource",
        slug: "resource",
        nameKey: "prepkit.registries.listingTypes.resource",
        sortOrder: 10,
      },
    ],
  ],
  [licenses, [{ id: "mit", displayName: "MIT License" }]],
  [
    sourceRepositories,
    [
      {
        id: "developer-roadmap",
        classification: "LINK_ONLY",
        licenseId: "non-redistributable",
      },
    ],
  ],
]);

const makeCaller = (locale: Locale) => {
  const db = {
    select: () => ({
      from: (table: object) => ({
        orderBy: async () => structuredClone(rowsByTable.get(table) ?? []),
      }),
    }),
  };
  return createCaller({
    db,
    locale,
    session: null,
    ip: null,
    t: () => "unused",
  } as never);
};

describe("public registry procedures", () => {
  it.each([
    ["en", "Algorithms", "Problem-solving techniques and complexity."],
    ["ar", "الخوارزميات", "تقنيات حل المشكلات والتعقيد."],
  ] as const)(
    "returns stable localized category payloads for %s",
    async (locale, displayName, displayDescription) => {
      const caller = makeCaller(locale);
      const first = await caller.registries.categories();
      const second = await caller.registries.categories();

      expect(first).toEqual(second);
      expect(first[0]).toMatchObject({ displayName, displayDescription });
    },
  );

  it("returns every registry through read-only public queries", async () => {
    const registries = makeCaller("en").registries;

    await expect(registries.topics()).resolves.toMatchObject([
      { displayName: "Arrays" },
    ]);
    await expect(registries.roles()).resolves.toMatchObject([
      { displayName: "Software engineer" },
    ]);
    await expect(registries.languages()).resolves.toMatchObject([
      { displayName: "JavaScript" },
    ]);
    await expect(registries.difficultyLevels()).resolves.toMatchObject([
      { displayName: "Easy" },
    ]);
    await expect(registries.listingTypes()).resolves.toMatchObject([
      // Prompt 62 P1-24: the "resource" listing type reads "Guide or article".
      { displayName: "Guide or article" },
    ]);
    await expect(registries.licenses()).resolves.toEqual([
      { id: "mit", displayName: "MIT License" },
    ]);
    await expect(registries.sourceRepositories()).resolves.toEqual([
      {
        id: "developer-roadmap",
        classification: "LINK_ONLY",
        licenseId: "non-redistributable",
      },
    ]);
  });

  it("fails closed when a registry translation key is absent", () => {
    expect(() => resolveRegistryLabel("en", "prepkit.missing.value")).toThrow(
      "Missing registry translation: en.prepkit.missing.value",
    );
  });
});
