import licensingFixture from "./fixtures/licensing.json";
import taxonomyFixture from "./fixtures/taxonomy.json";

export const SOURCE_CLASSIFICATIONS = [
  "EMBED_WITH_ATTRIBUTION",
  "SHARE_ALIKE_SECTION",
  "LINK_ONLY",
  "UNVERIFIED_BLOCKED",
] as const;
export const CATEGORY_IDS = [
  "algorithms",
  "data-structures",
  "system-design",
  "behavioral",
  "data-engineering",
] as const;
export const TOPIC_IDS = [
  "arrays",
  "strings",
  "linked-lists",
  "trees",
  "graphs",
  "heaps",
  "recursion",
  "backtracking",
  "binary-search",
  "sliding-window",
  "two-pointers",
  "intervals",
  "dynamic-programming",
  "concurrency",
  "databases",
  "networking",
  "object-oriented-design",
  "system-design",
  "behavioral",
  "sql",
  "ai-coding",
  "ai-mock-interviewer-for-software-engineers",
  "ai-assisted-coding",
  "code-comprehension-round",
  "ai-system-design",
  "rag",
  "llm",
  "agentic-systems",
  "company-ai-use-policies",
  "practice-without-cheating",
  "stacks",
  "greedy",
  "mathematics",
  "bit-manipulation",
  "security",
  "forward-deployed-engineering",
] as const;
export const ROLE_IDS = [
  "software-engineer",
  "frontend-engineer",
  "backend-engineer",
  "full-stack-engineer",
  "data-engineer",
  "mobile-engineer",
  "devops-engineer",
  "site-reliability-engineer",
  "ml-engineer",
  "engineering-manager",
  "security-engineer",
  "forward-deployed-engineer",
  // Prompt 67 A.1: building products with language models.
  "ai-engineer",
] as const;
export const PROGRAMMING_LANGUAGE_IDS = [
  "javascript",
  "typescript",
  "python",
  "java",
  "csharp",
  "cplusplus",
  "go",
  "rust",
  "sql",
  "kotlin",
  "swift",
] as const;
export const DIFFICULTY_LEVEL_IDS = [
  "easy",
  "medium",
  "hard",
  "unknown",
] as const;
export const LISTING_TYPE_IDS = [
  "resource",
  "course",
  "book",
  "repo",
  "tool",
  "community",
  "newsletter",
  "youtube",
  "jobboard",
  "unknown",
] as const;
export const LICENSE_IDS = [
  "cc-by-4.0",
  "cc-by-sa-4.0",
  "mit",
  "wtfpl-2.0",
  "non-redistributable",
  "cc-by-3.0",
  "apache-2.0",
  "cc0-1.0",
] as const;
export type SourceClassification = (typeof SOURCE_CLASSIFICATIONS)[number];
export type CategoryId = (typeof CATEGORY_IDS)[number];
export type TopicId = (typeof TOPIC_IDS)[number];
export type RoleId = (typeof ROLE_IDS)[number];
export type ProgrammingLanguageId = (typeof PROGRAMMING_LANGUAGE_IDS)[number];
export type DifficultyLevelId = (typeof DIFFICULTY_LEVEL_IDS)[number];
export type ListingTypeId = (typeof LISTING_TYPE_IDS)[number];
export type LicenseId = (typeof LICENSE_IDS)[number];
type SourceRepositoryRegistryEntry = Omit<
  (typeof licensingFixture.sourceRepositories)[number],
  "classification" | "licenseId"
> & { classification: SourceClassification; licenseId: LicenseId };

const named =
  <Id extends string>(group: string) =>
  (id: Id) => ({
    id,
    slug: id,
    nameKey: `prepkit.registries.${group}.${id}`,
  });

export const CATEGORY_REGISTRY = taxonomyFixture.categories as readonly (Omit<
  (typeof taxonomyFixture.categories)[number],
  "id" | "parentId"
> & { id: CategoryId; parentId: CategoryId | null })[];
export const TOPIC_REGISTRY = TOPIC_IDS.map(named("topics"));
export const ROLE_REGISTRY = ROLE_IDS.map(named("roles"));
export const LANGUAGE_REGISTRY = PROGRAMMING_LANGUAGE_IDS.map(
  named("languages"),
);
export const DIFFICULTY_LEVEL_REGISTRY = DIFFICULTY_LEVEL_IDS.map(
  named("difficultyLevels"),
);
export const LISTING_TYPE_REGISTRY = LISTING_TYPE_IDS.map(
  named("listingTypes"),
);
export const LICENSE_REGISTRY = licensingFixture.licenses as readonly (Omit<
  (typeof licensingFixture.licenses)[number],
  "id"
> & { id: LicenseId })[];
export const SOURCE_REPOSITORY_REGISTRY =
  licensingFixture.sourceRepositories as readonly SourceRepositoryRegistryEntry[];

export type SourceRepositoryId =
  (typeof SOURCE_REPOSITORY_REGISTRY)[number]["id"];

export const REGISTRY_SEED_VERSION = `${taxonomyFixture.version}+${licensingFixture.version}`;

type LicensePolicy = Pick<
  (typeof LICENSE_REGISTRY)[number],
  "embeddable" | "shareAlike"
>;

/** Keep application-level ingestion decisions aligned with the DB triggers. */
export function isSourceLicensePairAllowed(
  classification: SourceClassification,
  license: LicensePolicy,
): boolean {
  if (
    (classification === "LINK_ONLY" ||
      classification === "UNVERIFIED_BLOCKED") &&
    license.embeddable
  ) {
    return false;
  }
  if (license.shareAlike) return classification === "SHARE_ALIKE_SECTION";
  return classification !== "SHARE_ALIKE_SECTION";
}

/** True only when the registry entry may enter a derived-content pipeline. */
export function isEmbeddableSource(
  source: Pick<SourceRepositoryRegistryEntry, "classification" | "licenseId">,
): boolean {
  const license = LICENSE_REGISTRY.find((item) => item.id === source.licenseId);
  return Boolean(
    license?.embeddable &&
      isSourceLicensePairAllowed(source.classification, license) &&
      (source.classification === "EMBED_WITH_ATTRIBUTION" ||
        source.classification === "SHARE_ALIKE_SECTION"),
  );
}
