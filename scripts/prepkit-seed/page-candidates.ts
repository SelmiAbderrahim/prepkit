import { z } from "zod";
import {
  DIRECTORY_FAMILIES,
  DIRECTORY_GUARD,
  type DirectoryFamily,
} from "../../src/lib/prepkit/directory-pages";
import {
  CATEGORY_IDS,
  PROGRAMMING_LANGUAGE_IDS,
  ROLE_IDS,
  TOPIC_IDS,
} from "../../src/lib/prepkit/registries";

/**
 * 3x prompt 02: registry-driven programmatic page candidates.
 *
 * Every registry facet yields a candidate in each family it can serve, so a
 * new role, topic, language or company produces candidates without editing a
 * hand-kept list. Candidates are planning records, not pages: publication
 * still needs the unchanged runtime guard and reviewed eight-locale editorial.
 *
 * Existing candidate ids never change. A facet whose candidate already exists
 * under a historical id (for example `role-frontend`) keeps that id through
 * the alias tables below; hand-curated candidates without a registry facet
 * (for example `best-react`) are preserved as they are.
 */
export const pageFacets = z
  .object({
    category: z.enum(CATEGORY_IDS).optional(),
    topic: z.enum(TOPIC_IDS).optional(),
    role: z.enum(ROLE_IDS).optional(),
    language: z.enum(PROGRAMMING_LANGUAGE_IDS).optional(),
    company: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional(),
  })
  .strict()
  .refine((facets) => Object.keys(facets).length > 0);
export type PageFacets = z.infer<typeof pageFacets>;

export const pageCandidate = z
  .object({
    id: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(80),
    family: z.enum(DIRECTORY_FAMILIES),
    name: z.string().min(1),
    firstTranche: z.boolean(),
    minimum: z.record(z.number().int().positive()),
    facets: pageFacets.optional(),
  })
  .passthrough();
export type PageCandidate = z.infer<typeof pageCandidate>;

/** Historical ids kept stable for registry facets. */
const BEST_ALIASES: Record<string, string> = {
  "role:frontend-engineer": "best-frontend",
  "role:backend-engineer": "best-backend",
  "role:mobile-engineer": "best-mobile",
  "role:devops-engineer": "best-devops",
  "role:site-reliability-engineer": "best-sre",
  "role:engineering-manager": "best-engineering-management",
  "role:ml-engineer": "best-machine-learning",
};
const ROLE_ALIASES: Record<string, string> = {
  "frontend-engineer": "role-frontend",
  "backend-engineer": "role-backend",
  "full-stack-engineer": "role-full-stack",
  "mobile-engineer": "role-mobile",
  "devops-engineer": "role-devops",
  "site-reliability-engineer": "role-sre",
};
const TOPIC_ALIASES: Record<string, string> = {
  behavioral: "topic-behavioral-for-software-engineers",
  sql: "topic-sql-for-software-engineers",
};
/** Historical URL token for a language id (`cplusplus` became `cpp`). */
const LANGUAGE_TOKENS: Record<string, string> = { cplusplus: "cpp" };
const languageToken = (language: string) =>
  LANGUAGE_TOKENS[language] ?? language;

/** The guard minimum for a new candidate; historical minimums are kept. */
export function familyMinimum(family: DirectoryFamily): Record<string, number> {
  const listings = DIRECTORY_GUARD.minimumListings[family];
  const questions = DIRECTORY_GUARD.minimumQuestions[family];
  if (family === "best")
    return {
      listings,
      types: DIRECTORY_GUARD.bestListingTypes,
      publishers: DIRECTORY_GUARD.bestPublishers,
    };
  if (family === "role")
    return { roadmaps: 1, nodes: DIRECTORY_GUARD.roleRoadmapNodes, listings };
  if (family === "company")
    return { processes: 1, questions, listings, policies: 1 };
  return { questions, listings };
}

/**
 * The generic role. Pairing it with a category or topic would restate the
 * single-facet page (most reviewed listings carry it), so it never pairs.
 */
const GENERIC_ROLE = "software-engineer";
/** Behavioral preparation is language-independent. */
const LANGUAGE_FREE_CATEGORIES = new Set<string>(["behavioral"]);

export type ReviewedListingFacets = {
  tags: readonly string[];
  roles: readonly string[];
  languages: readonly string[];
};

export type CandidateInputs = {
  /** Current `launch-pages.json`; ids, names, minimums and flags survive. */
  existing: readonly unknown[];
  /** Company slugs from the reviewed company register and manifests. */
  companies: readonly string[];
  /**
   * Facets of reviewed listings. Open-ended pairs (role and topic, role and
   * language, language and topic) become candidates only when at least one
   * reviewed listing carries both, so no pair is proposed for an empty
   * intersection.
   */
  listings?: readonly ReviewedListingFacets[];
};

/** Deterministic: the same registries and inputs give byte-identical output. */
export function generatePageCandidates(inputs: CandidateInputs) {
  const existing = z.array(pageCandidate).parse(inputs.existing);
  const byId = new Map(existing.map((page) => [page.id, page]));
  if (byId.size !== existing.length) throw new Error("duplicate-candidate-id");
  const generated = new Map<string, PageCandidate>();
  const add = (
    family: DirectoryFamily,
    id: string,
    name: string,
    facets: PageFacets,
  ) => {
    if (generated.has(id)) return;
    const prior = byId.get(id);
    if (prior && prior.family !== family)
      throw new Error(`candidate-family-conflict:${id}`);
    generated.set(
      id,
      prior
        ? { ...prior, facets: prior.facets ?? facets }
        : {
            id,
            family,
            name,
            firstTranche: false,
            minimum: familyMinimum(family),
            facets,
          },
    );
  };
  const topics = new Set<string>(TOPIC_IDS);
  const roles = new Set<string>(ROLE_IDS);
  const languages = new Set<string>(PROGRAMMING_LANGUAGE_IDS);
  const seen = new Set<string>();
  for (const listing of inputs.listings ?? []) {
    const listingRoles = listing.roles.filter(
      (role) => roles.has(role) && role !== GENERIC_ROLE,
    );
    const listingTopics = listing.tags.filter((topic) => topics.has(topic));
    const listingLanguages = listing.languages.filter((language) =>
      languages.has(language),
    );
    for (const role of listingRoles) {
      for (const topic of listingTopics)
        seen.add(`role-topic:${role}:${topic}`);
      for (const language of listingLanguages)
        seen.add(`role-language:${role}:${language}`);
    }
    for (const language of listingLanguages)
      for (const topic of listingTopics)
        seen.add(`language-topic:${language}:${topic}`);
  }

  // Single facets, every family that can serve them.
  for (const category of CATEGORY_IDS)
    add("best", `best-${category}`, category, { category });
  for (const topic of TOPIC_IDS) add("best", `best-${topic}`, topic, { topic });
  for (const language of PROGRAMMING_LANGUAGE_IDS)
    add("best", `best-${languageToken(language)}`, language, { language });
  for (const role of ROLE_IDS)
    add("best", BEST_ALIASES[`role:${role}`] ?? `best-${role}`, role, {
      role,
    });
  for (const role of ROLE_IDS)
    add("role", ROLE_ALIASES[role] ?? `role-${role}`, role, { role });
  for (const topic of TOPIC_IDS)
    add("topic", TOPIC_ALIASES[topic] ?? `topic-${topic}`, topic, { topic });
  for (const language of PROGRAMMING_LANGUAGE_IDS)
    add("language", `language-${languageToken(language)}`, language, {
      language,
    });

  // Closed registry pairs: the five categories are the catalog's top-level
  // intents, so every specialist role and every language gets them.
  for (const role of ROLE_IDS) {
    if (role === GENERIC_ROLE) continue;
    for (const category of CATEGORY_IDS)
      add("best", `best-${category}-for-${role}`, `${category} for ${role}`, {
        category,
        role,
      });
  }
  for (const language of PROGRAMMING_LANGUAGE_IDS)
    for (const category of CATEGORY_IDS) {
      if (LANGUAGE_FREE_CATEGORIES.has(category)) continue;
      add(
        "best",
        `best-${languageToken(language)}-${category}`,
        `${language} ${category}`,
        { language, category },
      );
    }

  // Open pairs need reviewed evidence (see `CandidateInputs.listings`).
  for (const role of ROLE_IDS)
    for (const topic of TOPIC_IDS) {
      if (!seen.has(`role-topic:${role}:${topic}`)) continue;
      const name = `${topic} for ${role}`;
      add("best", `best-${topic}-for-${role}`, name, { topic, role });
      add("topic", `topic-${topic}-for-${role}`, name, { topic, role });
    }
  for (const role of ROLE_IDS)
    for (const language of PROGRAMMING_LANGUAGE_IDS)
      if (seen.has(`role-language:${role}:${language}`))
        add(
          "best",
          `best-${languageToken(language)}-for-${role}`,
          `${language} for ${role}`,
          { language, role },
        );
  for (const language of PROGRAMMING_LANGUAGE_IDS)
    for (const topic of TOPIC_IDS)
      if (seen.has(`language-topic:${language}:${topic}`))
        add(
          "best",
          `best-${languageToken(language)}-${topic}`,
          `${language} ${topic}`,
          { language, topic },
        );

  for (const company of [...new Set(inputs.companies)].sort())
    add("company", `company-${company}`, company, { company });

  // Historical candidates keep their original order first; new candidates
  // follow in generation order, so diffs stay reviewable.
  const pages: PageCandidate[] = existing.map(
    (page) => generated.get(page.id) ?? page,
  );
  for (const [id, page] of generated) if (!byId.has(id)) pages.push(page);
  for (const page of pages)
    if (page.id.length > 80)
      throw new Error(`candidate-id-too-long:${page.id}`);
  return pages;
}

/** Listing, question or company matches every facet the candidate names. */
export function recordMatchesFacets(
  record:
    | {
        kind: "listing";
        data: {
          categories: readonly string[];
          tags: readonly string[];
          roles: readonly string[];
          languages: readonly string[];
        };
      }
    | { kind: "question"; data: { topicId: string } }
    | { kind: "company"; data: { slug: string } },
  facets: PageFacets | undefined,
) {
  if (!facets) return false;
  if (record.kind === "listing")
    return (
      !facets.company &&
      (!facets.category || record.data.categories.includes(facets.category)) &&
      (!facets.topic || record.data.tags.includes(facets.topic)) &&
      (!facets.role || record.data.roles.includes(facets.role)) &&
      (!facets.language || record.data.languages.includes(facets.language))
    );
  if (record.kind === "question")
    // Questions carry a topic only; role or language pages take questions
    // from reviewed evidence, never from a guessed association.
    return (
      facets.topic === record.data.topicId &&
      !facets.category &&
      !facets.role &&
      !facets.language &&
      !facets.company
    );
  return facets.company === record.data.slug;
}

/**
 * Content-depth program, operator decision 2026-12-09: a PrepKit original
 * practice question counts toward a candidate's question minimum only on a
 * topic page with its topic or a language page with its language, the same
 * rule as `countedOriginalQuestions` in `src/lib/prepkit/directory-pages.ts`.
 * Originals are never associated with a company, best or role candidate, and
 * `DIRECTORY_GUARD` thresholds are unchanged.
 */
export function originalMatchesCandidate(
  family: string,
  facets: PageFacets | undefined,
  original: { topicId: string; languageId: string | null },
) {
  if (!facets) return false;
  if (family === "topic")
    return Boolean(facets.topic) && original.topicId === facets.topic;
  if (family === "language")
    return Boolean(facets.language) && original.languageId === facets.language;
  return false;
}

/** Same slug rule as `scripts/seed-prepkit-company-policies.mjs`. */
export const companySlug = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Companies in the reviewed policy register plus reviewed company records. */
export function candidateCompanySlugs(
  register: unknown,
  approved: unknown,
): string[] {
  const rows = z
    .array(z.object({ company: z.string().min(1) }))
    .parse(register);
  const records = z
    .array(z.object({ kind: z.string(), data: z.object({}).passthrough() }))
    .parse(approved);
  return [
    ...new Set([
      ...rows.map((row) => companySlug(row.company)),
      ...records.flatMap((record) =>
        record.kind === "company" && typeof record.data.slug === "string"
          ? [record.data.slug]
          : [],
      ),
    ]),
  ]
    .filter(Boolean)
    .sort();
}

/** Facets of the reviewed listings in an approved manifest. */
export function reviewedListingFacets(
  approved: unknown,
): ReviewedListingFacets[] {
  const records = z
    .array(z.object({ kind: z.string(), data: z.object({}).passthrough() }))
    .parse(approved);
  const list = z.array(z.string()).catch([]);
  return records
    .filter((record) => record.kind === "listing")
    .map((record) => ({
      tags: list.parse(record.data.tags),
      roles: list.parse(record.data.roles),
      languages: list.parse(record.data.languages),
    }));
}
