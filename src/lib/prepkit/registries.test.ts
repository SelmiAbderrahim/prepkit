import { describe, expect, it } from "vitest";

import licensingFixture from "./fixtures/licensing.json";
import taxonomyFixture from "./fixtures/taxonomy.json";
import {
  CATEGORY_IDS,
  CATEGORY_REGISTRY,
  DIFFICULTY_LEVEL_IDS,
  DIFFICULTY_LEVEL_REGISTRY,
  LANGUAGE_REGISTRY,
  LICENSE_IDS,
  LICENSE_REGISTRY,
  LISTING_TYPE_IDS,
  LISTING_TYPE_REGISTRY,
  PROGRAMMING_LANGUAGE_IDS,
  REGISTRY_SEED_VERSION,
  ROLE_IDS,
  ROLE_REGISTRY,
  SOURCE_CLASSIFICATIONS,
  SOURCE_REPOSITORY_REGISTRY,
  TOPIC_IDS,
  TOPIC_REGISTRY,
  isEmbeddableSource,
  isSourceLicensePairAllowed,
} from "./registries";

const named = (group: string, ids: readonly string[]) =>
  ids.map((id) => ({
    id,
    slug: id,
    nameKey: `prepkit.registries.${group}.${id}`,
  }));

describe("typed PrepKit registries", () => {
  it("matches every checked-in taxonomy fixture", () => {
    expect(CATEGORY_IDS).toEqual(
      taxonomyFixture.categories.map(({ id }) => id),
    );
    expect(CATEGORY_REGISTRY).toEqual(taxonomyFixture.categories);
    expect(TOPIC_IDS).toEqual(taxonomyFixture.topics);
    expect(TOPIC_REGISTRY).toEqual(named("topics", taxonomyFixture.topics));
    expect(ROLE_IDS).toEqual(taxonomyFixture.roles);
    expect(ROLE_REGISTRY).toEqual(named("roles", taxonomyFixture.roles));
    expect(PROGRAMMING_LANGUAGE_IDS).toEqual(taxonomyFixture.languages);
    expect(LANGUAGE_REGISTRY).toEqual(
      named("languages", taxonomyFixture.languages),
    );
    expect(DIFFICULTY_LEVEL_IDS).toEqual(taxonomyFixture.difficultyLevels);
    expect(DIFFICULTY_LEVEL_REGISTRY).toEqual(
      named("difficultyLevels", taxonomyFixture.difficultyLevels),
    );
    expect(LISTING_TYPE_IDS).toEqual(taxonomyFixture.listingTypes);
    expect(LISTING_TYPE_REGISTRY).toEqual(
      named("listingTypes", taxonomyFixture.listingTypes),
    );
  });

  it("matches every checked-in license and source fixture", () => {
    expect(LICENSE_IDS).toEqual(licensingFixture.licenses.map(({ id }) => id));
    expect(LICENSE_REGISTRY).toEqual(licensingFixture.licenses);
    expect(SOURCE_REPOSITORY_REGISTRY).toEqual(
      licensingFixture.sourceRepositories,
    );
    expect(new Set(SOURCE_CLASSIFICATIONS)).toEqual(
      new Set(
        licensingFixture.sourceRepositories.map(
          ({ classification }) => classification,
        ),
      ),
    );
    expect(REGISTRY_SEED_VERSION).toBe(
      `${taxonomyFixture.version}+${licensingFixture.version}`,
    );
  });

  it("accepts exactly the valid classification and license combinations", () => {
    const plain = { embeddable: true, shareAlike: false };
    const shareAlike = { embeddable: true, shareAlike: true };
    const blocked = { embeddable: false, shareAlike: false };

    expect(isSourceLicensePairAllowed("EMBED_WITH_ATTRIBUTION", plain)).toBe(
      true,
    );
    expect(isSourceLicensePairAllowed("SHARE_ALIKE_SECTION", plain)).toBe(
      false,
    );
    expect(isSourceLicensePairAllowed("SHARE_ALIKE_SECTION", shareAlike)).toBe(
      true,
    );
    expect(
      isSourceLicensePairAllowed("EMBED_WITH_ATTRIBUTION", shareAlike),
    ).toBe(false);
    expect(isSourceLicensePairAllowed("LINK_ONLY", plain)).toBe(false);
    expect(isSourceLicensePairAllowed("UNVERIFIED_BLOCKED", plain)).toBe(false);
    expect(isSourceLicensePairAllowed("LINK_ONLY", blocked)).toBe(true);
    expect(isSourceLicensePairAllowed("UNVERIFIED_BLOCKED", blocked)).toBe(
      true,
    );
  });

  it("allows derived content only for the reviewed embeddable sources", () => {
    const embeddableIds = SOURCE_REPOSITORY_REGISTRY.filter(
      isEmbeddableSource,
    ).map(({ id }) => id);
    expect(embeddableIds).toEqual([
      "system-design-primer",
      "tech-interview-handbook",
      "coding-interview-university",
      "javascript-algorithms",
      "free-programming-books",
      "data-engineering-roadmap",
      "olshansk-interview",
      "neetcode-150-blind-75",
      "open-source-guides",
      "engineering-playbook",
      "front-end-interview-handbook",
      "data-science-for-beginners",
      "front-end-interview-questions",
      "data-science-interviews",
      "reverse-interview",
      "google-eng-practices",
      "school-of-sre",
      "interactive-coding-challenges",
      "art-of-command-line",
      "book-of-secret-knowledge",
      "devops-roadmap",
      "owasp-cheat-sheets",
      "owasp-wstg",
      "owasp-asvs",
      "owasp-top10",
      "ml-for-beginners",
      "ai-for-beginners",
      "generative-ai-for-beginners",
      "made-with-ml",
      "sql-server-samples",
      "introduction-to-sql",
      "domain-driven-hexagon",
      "java-design-patterns",
      "microsoft-api-guidelines",
      "zalando-api-guidelines",
      "javascript-testing-best-practices",
      "node-best-practices",
      "android-architecture-samples",
      "now-in-android",
      "swift-composable-architecture",
      "awesome-ios",
      "awesome-android-ui",
      "awesome-go",
      "awesome-rust",
      "awesome-python",
      "ossu-computer-science",
      "the-algorithms-java",
    ]);
    expect(
      isEmbeddableSource({
        classification: "EMBED_WITH_ATTRIBUTION",
        licenseId: "missing" as never,
      }),
    ).toBe(false);
  });
});
