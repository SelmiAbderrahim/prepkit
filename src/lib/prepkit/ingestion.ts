import { createHash } from "node:crypto";

import { guidePaths } from "./guide-sources";

/**
 * PrepKit source-ingestion contract.
 *
 * Pure definitions and guards shared by the ingestion service, the CLI job,
 * and the dry-run script. The rules are in
 * `docs/content-licensing.md`. Changing a pinned commit or license digest is a
 * reviewed code change that must update `fixtures/licensing.json` in the same
 * commit.
 */

export const INGESTION_SOURCE_IDS = [
  "system-design-primer",
  "tech-interview-handbook",
  "javascript-algorithms",
  "free-programming-books",
  "neetcode-150-blind-75",
  "data-engineering-roadmap",
  "coding-interview-university",
  "open-source-guides",
  "engineering-playbook",
  "front-end-interview-handbook",
  "data-science-for-beginners",
  "front-end-interview-questions",
  "data-science-interviews",
  "reverse-interview",
] as const;
export type IngestionSourceId = (typeof INGESTION_SOURCE_IDS)[number];

export type IngestionSection = "directory" | "share-alike";
export type IngestionClassification =
  | "EMBED_WITH_ATTRIBUTION"
  | "SHARE_ALIKE_SECTION";

export const INGESTION_LIMITS = {
  maxFileBytes: 1_048_576,
  maxLicenseBytes: 65_536,
  maxTreeEntries: 20_000,
  maxTitleLength: 200,
  maxExcerptLength: 480,
  maxNoticeLength: 2_000,
  maxRecordsPerSource: 1_000,
  maxRoadmapNodes: 400,
} as const;

export type IngestionSourceDefinition = {
  id: IngestionSourceId;
  owner: string;
  repo: string;
  branch: string;
  pinnedCommit: string;
  licensePath: string;
  /** SHA-256 of the exact license file at `pinnedCommit`, from the ledger. */
  licenseSha256: string;
  licenseId: "cc-by-4.0" | "cc-by-sa-4.0" | "mit";
  classification: IngestionClassification;
  section: IngestionSection;
  workTitle: string;
  creator: string;
  /**
   * Notice rendered with every derived record. `null` means the verbatim
   * license file is short enough to render in full (MIT and the primer's
   * CC BY statement). Long Creative Commons legal codes use the supplied
   * notices plus the canonical legal-code URI; the complete text is kept in
   * `prepkit_source_license_snapshots`.
   */
  requiredNotice: string | null;
  /** Exact files fetched at the pinned commit. */
  fetchPaths: readonly string[];
  /** Additional tree paths fetched at the pinned commit. */
  fetchPattern: RegExp | null;
  /** Tree paths recorded by name and blob SHA only; content is never read. */
  metadataPattern: RegExp | null;
  maxFiles: number;
  modificationNote: string;
  produces: "listing" | "question" | "roadmap";
};

/** Acquisition may record a cleared discovery source before a publication
 * adapter exists. Runtime ingestion still requires IngestionSourceId. */
export type AcquisitionSourceDefinition = Omit<
  IngestionSourceDefinition,
  "id" | "licenseId"
> & { id: string; licenseId: string };

export const INGESTION_SOURCES: Record<
  IngestionSourceId,
  IngestionSourceDefinition
> = {
  "system-design-primer": {
    id: "system-design-primer",
    owner: "donnemartin",
    repo: "system-design-primer",
    branch: "master",
    pinnedCommit: "ae9bbd7b02d90b9866215de185217d33f39ab733",
    licensePath: "LICENSE.txt",
    licenseSha256:
      "9a7492f956e845e14e04f42e3f6cdd971460a231eeb04317af9e6aace1470876",
    licenseId: "cc-by-4.0",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "The System Design Primer",
    creator: "Donne Martin",
    requiredNotice: null,
    fetchPaths: [],
    fetchPattern: /^solutions\/system_design\/[a-z0-9_]+\/README\.md$/,
    metadataPattern: /^resources\/flash_cards\/[A-Za-z0-9 ._-]+\.apkg$/,
    maxFiles: 40,
    modificationNote:
      "PrepKit selected exercise titles and shortened each opening paragraph, removing Markdown, code, and images. Anki decks are listed by name only; deck contents are not copied.",
    produces: "listing",
  },
  "tech-interview-handbook": {
    id: "tech-interview-handbook",
    owner: "yangshun",
    repo: "tech-interview-handbook",
    branch: "main",
    pinnedCommit: "e1d28e8886c0b6ff3e50da991ce0e895134ddc59",
    licensePath: "LICENSE",
    licenseSha256:
      "32fa4846f7ff3795bc51bfeb7d2a902d69a3e06f74ad472702bcff587009bc2e",
    licenseId: "mit",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Tech Interview Handbook / Grind 75",
    creator: "Yangshun Tay",
    requiredNotice: null,
    fetchPaths: [
      "apps/website/contents/_components/QuestionGroups.json",
      ...guidePaths("tech-interview-handbook"),
    ],
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: 1 + guidePaths("tech-interview-handbook").length,
    modificationNote:
      "PrepKit kept only Grind 75 question titles, difficulty, topic, and LeetCode links. The weekly schedule, durations, and ordering are not copied, and no LeetCode problem text is stored. For selected handbook guides PrepKit kept the title and a shortened summary; guide bodies, question lists, images, and links are not copied.",
    produces: "question",
  },
  "javascript-algorithms": {
    id: "javascript-algorithms",
    owner: "trekhleb",
    repo: "javascript-algorithms",
    branch: "master",
    pinnedCommit: "85293e3e2b88f4d2ce330d956b139cf628aa1e82",
    licensePath: "LICENSE",
    licenseSha256:
      "fa87ec64a7ecbf02d8c195e8fef346c09d234857abdf5b084955a1fb7f8c15ad",
    licenseId: "mit",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "JavaScript Algorithms and Data Structures",
    creator: "Oleksii Trekhleb",
    requiredNotice: null,
    fetchPaths: [],
    fetchPattern:
      /^src\/(?:algorithms\/[a-z0-9-]+\/[a-z0-9-]+|data-structures\/[a-z0-9-]+)\/README\.md$/,
    metadataPattern: null,
    maxFiles: 250,
    modificationNote:
      "PrepKit kept each README title and bounded explanatory paragraphs before references, removing Markdown, code, lists, and images. Linked explanations and external images are not copied.",
    produces: "listing",
  },
  "free-programming-books": {
    id: "free-programming-books",
    owner: "EbookFoundation",
    repo: "free-programming-books",
    branch: "main",
    pinnedCommit: "07fdc1d3cbafe8a7ff6e5dedf2aed35778092ac7",
    licensePath: "LICENSE",
    licenseSha256:
      "f5b745ef98087f531e719ee8ca6a96809444573ecc7173c6fa68eaad39b3cc3f",
    licenseId: "cc-by-4.0",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Free Programming Books",
    creator: "Free Ebook Foundation and contributors",
    requiredNotice:
      "“Free Programming Books” by the Free Ebook Foundation and contributors is licensed under the Creative Commons Attribution 4.0 International Public License (https://creativecommons.org/licenses/by/4.0/legalcode). The licensor offers the licensed material as-is and makes no representations or warranties of any kind (Section 5 of the license). The license covers the repository's list files, not the linked books, covers, or downloads.",
    fetchPaths: ["books/free-programming-books-subjects.md"],
    fetchPattern: /^books\/free-programming-books-langs\.md$/,
    metadataPattern: null,
    maxFiles: 2,
    modificationNote:
      "PrepKit selected relevant subject and programming-language sections and kept each book's title, authors, format, and link. Descriptions and taxonomy associations are written by PrepKit from list metadata; linked book content is not copied.",
    produces: "listing",
  },
  "neetcode-150-blind-75": {
    id: "neetcode-150-blind-75",
    owner: "envico801",
    repo: "Neetcode-150-and-Blind-75",
    branch: "main",
    pinnedCommit: "5c033cb33bb33b8e2c028128e54c2a87709586f0",
    licensePath: "LICENSE",
    licenseSha256:
      "efd580581f79c87a25ae9568790617684f388527aeaa22b78bd38d524e2f2096",
    licenseId: "mit",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Neetcode 150 and Blind 75",
    creator: "Enzo Davico",
    requiredNotice: null,
    fetchPaths: ["README.md"],
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: 1,
    modificationNote:
      "PrepKit kept only each problem's title, pattern, difficulty, list membership, and LeetCode link. Solutions, quizzes, Anki content, NeetCode links, videos, and ordering are not copied.",
    produces: "question",
  },
  "data-engineering-roadmap": {
    id: "data-engineering-roadmap",
    owner: "data-burst",
    repo: "data-engineering-roadmap",
    branch: "main",
    pinnedCommit: "7dc77bcf09905298402b58f6dee83e7926058a47",
    licensePath: "LICENSE",
    licenseSha256:
      "d12e3dae516b7068de9d16f3a68533d1b2e4150d8f4c6f53063f938191078cbc",
    licenseId: "mit",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Data Engineering Roadmap",
    creator: "DataBurst",
    requiredNotice: null,
    fetchPaths: ["roadmap.yaml", "cloud-roadmap.yaml"],
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: 2,
    modificationNote:
      "PrepKit converted the roadmap topic names and hierarchy into a roadmap tree. Step summaries are written by PrepKit. Linked courses, articles, and books are separate works and are not copied.",
    produces: "roadmap",
  },
  "coding-interview-university": {
    id: "coding-interview-university",
    owner: "jwasham",
    repo: "coding-interview-university",
    branch: "main",
    pinnedCommit: "717298bf219a30d7fb0671285c5f057b1bb74b27",
    licensePath: "LICENSE.txt",
    licenseSha256:
      "da89f9867822be4b8adb1e601d9e9226c195016c6508015eb7593e68ead0c98a",
    licenseId: "cc-by-sa-4.0",
    classification: "SHARE_ALIKE_SECTION",
    section: "share-alike",
    workTitle: "Coding Interview University",
    creator: "John Washam",
    requiredNotice:
      "“Coding Interview University” by John Washam is licensed under the Creative Commons Attribution-ShareAlike 4.0 International Public License (https://creativecommons.org/licenses/by-sa/4.0/legalcode). The licensor offers the licensed material as-is and makes no representations or warranties of any kind (Section 5 of the license). This adapted section and its contributions are licensed under CC BY-SA 4.0.",
    fetchPaths: ["README.md"],
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: 1,
    modificationNote:
      "PrepKit converted selected study-plan section and topic headings into a roadmap tree. Links, checklists, and commentary are not copied. Step summaries are written by PrepKit.",
    produces: "roadmap",
  },
  "open-source-guides": {
    id: "open-source-guides",
    owner: "github",
    repo: "opensource.guide",
    branch: "main",
    pinnedCommit: "e7ac98e94600c5eea834f9a026c000d26b28df24",
    licensePath: "LICENSE",
    licenseSha256:
      "83cc663721b1bbf538756b65cffb215226e8c6be0fcf4a19a5a29dbb12f0cd5c",
    licenseId: "cc-by-4.0",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Open Source Guides",
    creator: "Open Source Guides authors",
    requiredNotice:
      "Content based on “Open Source Guides” (https://github.com/github/opensource.guide) by the Open Source Guides authors, used under the Creative Commons Attribution 4.0 International Public License (https://creativecommons.org/licenses/by/4.0/legalcode). The licensor offers the licensed material as-is and makes no representations or warranties of any kind (Section 5 of the license). The license grants no trademark permissions.",
    fetchPaths: guidePaths("open-source-guides"),
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: guidePaths("open-source-guides").length,
    modificationNote:
      "PrepKit kept each English article's title and a shortened front-matter summary. Article bodies, quotations, images, translations, and links are not copied.",
    produces: "listing",
  },
  "engineering-playbook": {
    id: "engineering-playbook",
    owner: "microsoft",
    repo: "code-with-engineering-playbook",
    branch: "main",
    pinnedCommit: "016770e43d8a75be87b98c000c049f07c4a6e6f8",
    licensePath: "LICENSE",
    licenseSha256:
      "9bbc1ea9fe5c96df01b311a2ac864d5b18fc87b9948bfd14770e4b44db755ee9",
    licenseId: "cc-by-4.0",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "ISE Engineering Fundamentals Playbook",
    creator: "Microsoft and playbook contributors",
    requiredNotice:
      "“ISE Engineering Fundamentals Playbook” (https://github.com/microsoft/code-with-engineering-playbook) by Microsoft and playbook contributors is licensed under the Creative Commons Attribution 4.0 International Public License (https://creativecommons.org/licenses/by/4.0/legalcode). The licensor offers the licensed material as-is and makes no representations or warranties of any kind (Section 5 of the license).",
    fetchPaths: guidePaths("engineering-playbook"),
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: guidePaths("engineering-playbook").length,
    modificationNote:
      "PrepKit kept each selected page's title and a shortened opening paragraph, removing Markdown, code, tables, and images. Page bodies, templates, and links are not copied.",
    produces: "listing",
  },
  "front-end-interview-handbook": {
    id: "front-end-interview-handbook",
    owner: "yangshun",
    repo: "front-end-interview-handbook",
    branch: "main",
    pinnedCommit: "8e867581255f40aa0f16977287e5472c3b906874",
    licensePath: "LICENSE",
    licenseSha256:
      "32fa4846f7ff3795bc51bfeb7d2a902d69a3e06f74ad472702bcff587009bc2e",
    licenseId: "mit",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Front End Interview Handbook",
    creator: "Yangshun Tay",
    requiredNotice: null,
    fetchPaths: guidePaths("front-end-interview-handbook"),
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: guidePaths("front-end-interview-handbook").length,
    modificationNote:
      "PrepKit kept each selected English page's title and a shortened summary, removing Markdown, code, and images. Answers, company question lists, translations, and links are not copied.",
    produces: "listing",
  },
  "data-science-for-beginners": {
    id: "data-science-for-beginners",
    owner: "microsoft",
    repo: "Data-Science-For-Beginners",
    branch: "main",
    pinnedCommit: "4d2ac427ad6f022e73a75c4f46a28bbb7978ec3f",
    licensePath: "LICENSE",
    licenseSha256:
      "c2cfccb812fe482101a8f04597dfc5a9991a6b2748266c47ac91b6a5aae15383",
    licenseId: "mit",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Data Science for Beginners",
    creator: "Microsoft Corporation",
    requiredNotice: null,
    fetchPaths: guidePaths("data-science-for-beginners"),
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: guidePaths("data-science-for-beginners").length,
    modificationNote:
      "PrepKit kept each selected English lesson's title and a shortened opening paragraph, removing Markdown, code, quizzes, sketchnotes, and images. Lesson bodies, assignments, translations, and links are not copied.",
    produces: "listing",
  },
  "front-end-interview-questions": {
    id: "front-end-interview-questions",
    owner: "h5bp",
    repo: "Front-end-Developer-Interview-Questions",
    branch: "main",
    pinnedCommit: "33f5498b653e7ae061ee5a65a0b44e9ab860502c",
    licensePath: "LICENSE.md",
    licenseSha256:
      "bc7fe32ab501641a7302a91bbf350a4cdcf0978f101d9f8376b7b528c71be98c",
    licenseId: "mit",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Front-end Developer Interview Questions",
    creator: "Contributors to h5bp/Front-end-Developer-Interview-Questions",
    requiredNotice: null,
    fetchPaths: guidePaths("front-end-interview-questions"),
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: guidePaths("front-end-interview-questions").length,
    modificationNote:
      "PrepKit kept each question page's title. The questions themselves, their order, translations, and links are not copied; PrepKit writes the summary.",
    produces: "listing",
  },
  "data-science-interviews": {
    id: "data-science-interviews",
    owner: "alexeygrigorev",
    repo: "data-science-interviews",
    branch: "master",
    pinnedCommit: "919f44547ef5ffc2bd59674fd301940529f4c1a8",
    licensePath: "LICENSE",
    licenseSha256:
      "7e7170e3cebf88a9f60c7b8421418323c09304da1af4d5e90f4da1dc1c8a2661",
    licenseId: "cc-by-4.0",
    classification: "EMBED_WITH_ATTRIBUTION",
    section: "directory",
    workTitle: "Data Science Interviews",
    creator: "Alexey Grigorev and contributors",
    requiredNotice:
      "“Data Science Interviews” (https://github.com/alexeygrigorev/data-science-interviews) by Alexey Grigorev and contributors is licensed under the Creative Commons Attribution 4.0 International Public License (https://creativecommons.org/licenses/by/4.0/legalcode). The licensor offers the licensed material as-is and makes no representations or warranties of any kind (Section 5 of the license).",
    fetchPaths: guidePaths("data-science-interviews"),
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: guidePaths("data-science-interviews").length,
    modificationNote:
      "PrepKit kept each question file's title. Questions, community answers, code, and links are not copied; PrepKit writes the summary.",
    produces: "listing",
  },
  "reverse-interview": {
    id: "reverse-interview",
    owner: "viraptor",
    repo: "reverse-interview",
    branch: "master",
    pinnedCommit: "6ac03294dc87055eab288ba595a6fd49b54049f4",
    licensePath: "LICENSE",
    licenseSha256:
      "53c47323cd4d99ad54c652c2bbdc56d17a17e1689aef8efc605f1d6ea1f325a1",
    licenseId: "cc-by-sa-4.0",
    classification: "SHARE_ALIKE_SECTION",
    section: "share-alike",
    workTitle: "Reverse interview",
    creator: "viraptor and contributors",
    requiredNotice:
      "“Reverse interview” (https://github.com/viraptor/reverse-interview) by viraptor and contributors is licensed under the Creative Commons Attribution-ShareAlike 4.0 International Public License (https://creativecommons.org/licenses/by-sa/4.0/legalcode). The licensor offers the licensed material as-is and makes no representations or warranties of any kind (Section 5 of the license). This adapted section and its contributions are licensed under CC BY-SA 4.0.",
    fetchPaths: guidePaths("reverse-interview"),
    fetchPattern: null,
    metadataPattern: null,
    maxFiles: 1,
    modificationNote:
      "PrepKit kept the repository title and a shortened introduction. The question list, translations, and links are not copied. This adapted section is licensed under CC BY-SA 4.0.",
    produces: "listing",
  },
};

export function isIngestionSourceId(
  value: unknown,
): value is IngestionSourceId {
  return (
    typeof value === "string" &&
    (INGESTION_SOURCE_IDS as readonly string[]).includes(value)
  );
}

// ── Permanent LINK-ONLY guard ───────────────────────────────────────────
// roadmap.sh, kamranahmedse/developer-roadmap, and NeetCode.io are locked
// link-only by product policy. No configuration, registry edit, or source
// definition can make them ingestible.

/** Source ids that are permanently link-only (roadmap.sh, NeetCode.io). */
export const PERMANENT_LINK_ONLY_SOURCE_IDS = [
  "developer-roadmap",
  "neetcode-io",
] as const;
const LINK_ONLY_SOURCE_IDS = new Set<string>(PERMANENT_LINK_ONLY_SOURCE_IDS);
const LINK_ONLY_REPOSITORIES = new Set(["kamranahmedse/developer-roadmap"]);
const LINK_ONLY_HOST = /(^|\.)(roadmap\.sh|neetcode\.io)$/i;

export function isPermanentlyLinkOnly(target: {
  sourceId?: string | null;
  repository?: string | null;
  url?: string | null;
}): boolean {
  if (target.sourceId && LINK_ONLY_SOURCE_IDS.has(target.sourceId)) {
    return true;
  }
  if (
    target.repository &&
    LINK_ONLY_REPOSITORIES.has(target.repository.toLowerCase())
  ) {
    return true;
  }
  if (target.url) {
    try {
      const parsed = new URL(target.url);
      if (LINK_ONLY_HOST.test(parsed.hostname)) return true;
      if (
        /^(www\.)?github\.com$/i.test(parsed.hostname) &&
        /^\/kamranahmedse\/developer-roadmap(\/|$)/i.test(parsed.pathname)
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export type IngestionErrorCode =
  | "link-only-source"
  | "blocked-source"
  | "source-unregistered"
  | "registry-mismatch"
  | "license-mismatch"
  | "license-missing"
  | "fetch-failed"
  | "hash-mismatch"
  | "limit-exceeded"
  | "parse-failed"
  | "write-failed"
  | "run-conflict";

/** Error codes that fail closed and unpublish the source's derived bodies. */
export const QUARANTINE_ERROR_CODES: readonly IngestionErrorCode[] = [
  "link-only-source",
  "blocked-source",
  "registry-mismatch",
  "license-mismatch",
  "license-missing",
];

/** Error codes a retry cannot fix; they skip backoff and dead-letter. */
export const NON_RETRYABLE_ERROR_CODES: readonly IngestionErrorCode[] = [
  ...QUARANTINE_ERROR_CODES,
  "source-unregistered",
  "limit-exceeded",
  "parse-failed",
  "run-conflict",
];

export class IngestionError extends Error {
  constructor(
    readonly code: IngestionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "IngestionError";
  }
}

/** i18n key under `prepkit.ingestion.errors` for each machine code. */
export const INGESTION_ERROR_MESSAGE_KEYS: Record<IngestionErrorCode, string> =
  {
    "link-only-source": "linkOnlySource",
    "blocked-source": "blockedSource",
    "source-unregistered": "sourceUnregistered",
    "registry-mismatch": "registryMismatch",
    "license-mismatch": "licenseMismatch",
    "license-missing": "licenseMissing",
    "fetch-failed": "fetchFailed",
    "hash-mismatch": "hashMismatch",
    "limit-exceeded": "limitExceeded",
    "parse-failed": "parseFailed",
    "write-failed": "writeFailed",
    "run-conflict": "runConflict",
  };

export type RegistrySource = {
  id: string;
  repositoryUrl: string;
  licenseId: string;
  classification: string;
};

/**
 * Service-layer rights gate. Runs before any fetch and again inside the
 * write transaction. A LINK_ONLY or UNVERIFIED_BLOCKED registry row can never
 * produce derived content; roadmap.sh and NeetCode.io are refused even if a
 * definition or registry row claims otherwise.
 */
export function assertSourceIngestible(
  definition: IngestionSourceDefinition,
  registry: RegistrySource | null | undefined,
): void {
  const repository = `${definition.owner}/${definition.repo}`;
  if (
    isPermanentlyLinkOnly({
      sourceId: definition.id,
      repository,
      url: registry?.repositoryUrl,
    })
  ) {
    throw new IngestionError(
      "link-only-source",
      "Permanent link-only source refused",
    );
  }
  if (!registry) {
    throw new IngestionError(
      "source-unregistered",
      "Source is missing from the registry",
    );
  }
  if (registry.classification === "LINK_ONLY") {
    throw new IngestionError(
      "link-only-source",
      "Registry marks this source link-only",
    );
  }
  if (registry.classification !== "EMBED_WITH_ATTRIBUTION") {
    if (registry.classification !== "SHARE_ALIKE_SECTION") {
      throw new IngestionError(
        "blocked-source",
        "Registry does not approve this source",
      );
    }
  }
  if (
    registry.classification !== definition.classification ||
    registry.licenseId !== definition.licenseId ||
    registry.repositoryUrl.toLowerCase() !==
      `https://github.com/${repository}`.toLowerCase()
  ) {
    throw new IngestionError(
      "registry-mismatch",
      "Registry and pinned source definition disagree",
    );
  }
}

/**
 * Final per-record write guard. It accepts only embeddable classifications,
 * requires the share-alike partition for share-alike sources, and refuses any
 * link-only destination.
 */
export function assertDerivedWriteAllowed(
  classification: string,
  section: IngestionSection,
  urls: readonly string[],
): void {
  if (
    classification !== "EMBED_WITH_ATTRIBUTION" &&
    classification !== "SHARE_ALIKE_SECTION"
  ) {
    throw new IngestionError(
      "link-only-source",
      "Derived writes require an embeddable source",
    );
  }
  if (
    (classification === "SHARE_ALIKE_SECTION") !==
    (section === "share-alike")
  ) {
    throw new IngestionError(
      "registry-mismatch",
      "Share-alike records must use the share-alike partition",
    );
  }
  for (const url of urls) {
    if (isPermanentlyLinkOnly({ url })) {
      throw new IngestionError(
        "link-only-source",
        "Derived record points at a link-only source",
      );
    }
  }
}

// ── Hashing and identifiers ─────────────────────────────────────────────

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Git blob object id (SHA-1) used by the GitHub tree API. */
export function gitBlobSha(bytes: Uint8Array): string {
  return createHash("sha1")
    .update(`blob ${bytes.byteLength}\0`)
    .update(bytes)
    .digest("hex");
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [
          key,
          canonical((value as Record<string, unknown>)[key]),
        ]),
    );
  }
  return value;
}

export function hashRecord(value: unknown): string {
  return sha256Hex(JSON.stringify(canonical(value)));
}

/** Deterministic UUID (version 8 layout) so reruns keep stable node IDs. */
export function stableUuid(namespace: string, key: string): string {
  const hex = sha256Hex(`${namespace}\0${key}`).slice(0, 32).split("");
  hex[12] = "8";
  hex[16] = ((Number.parseInt(hex[16] as string, 16) & 0x3) | 0x8).toString(16);
  const s = hex.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

// ── URL and text safety ─────────────────────────────────────────────────

function privateIPv4(host: string): boolean {
  const parts = host.split(".").map((p) => Number.parseInt(p, 10));
  // Prompt 19 root-cause fix: the caller's four-octet regex and URL parser
  // already establish the shape and range. Keeping a second impossible guard
  // made the security branch untestable without weakening the public parser.
  const [a, b, c] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/**
 * Returns a normalized public HTTPS URL, or `null` when the value is not
 * HTTPS, carries credentials, or names a loopback, private, link-local,
 * reserved, or single-label host. Ingestion never fetches these URLs; the
 * check stops unsafe outbound links from reaching public pages.
 */
export function safePublicHttpsUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    if (privateIPv4(host)) return null;
  } else if (host.includes(":")) {
    // Only global-unicast IPv6 literals (2000::/3) are public.
    if (!/^[23][0-9a-f]{0,3}:/.test(host)) return null;
  } else if (
    !host.includes(".") ||
    host === "localhost" ||
    /\.(localhost|local|internal|lan|home\.arpa|test|invalid|example)$/.test(
      host,
    )
  ) {
    return null;
  }
  const normalized = parsed.toString();
  return normalized.length <= 2048 ? normalized : null;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

/**
 * Converts untrusted Markdown to bounded plain text before storage. It drops
 * HTML, comments, code blocks, images, link targets, and control or bidi
 * override characters, so no markup or script from a source reaches the
 * database or a rendered page.
 */
export function markdownToPlainText(
  markdown: string,
  maxLength: number,
): string {
  let text = markdown.replace(/\r\n?/g, "\n");
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/```[\s\S]*?```/g, " ").replace(/~~~[\s\S]*?~~~/g, " ");
  text = text.replace(
    /<(script|style|iframe|object|embed|svg|math)\b[\s\S]*?<\/\1\s*>/gi,
    " ",
  );
  text = text.replace(/<[^>]*>/g, " ");
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1");
  text = text.replace(/`+([^`]*)`+/g, "$1");
  text = text.replace(/(\*\*|__|~~)(\S[\s\S]*?)\1/g, "$2");
  text = text.replace(
    /(^|[\s(])[*_](\S[^*_\n]*?)[*_](?=[\s).,;:!?]|$)/g,
    "$1$2",
  );
  text = text.replace(/^\s{0,3}(#{1,6}|>+|[-*+]|\d+[.)])\s+/gm, "");
  text = text.replace(
    /&(amp|lt|gt|quot|#39|apos|nbsp);/g,
    (m) => ENTITIES[m] as string,
  );
  text = text.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the intent.
    /[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩﻿]/g,
    "",
  );
  text = text.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength - 1);
  const boundary = cut.lastIndexOf(" ");
  return `${(boundary > maxLength / 2 ? cut.slice(0, boundary) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

export function cleanTitle(raw: string): string {
  return markdownToPlainText(raw, INGESTION_LIMITS.maxTitleLength);
}

// ── Typed records produced by the parsers ───────────────────────────────

export const QUESTION_LIST_IDS = [
  "blind_75",
  "grind_75",
  "neetcode_150",
] as const;
export type QuestionListId = (typeof QUESTION_LIST_IDS)[number];

export type IngestListing = {
  kind: "listing";
  key: string;
  sourcePath: string;
  title: string;
  description: string;
  url: string;
  type: "resource" | "book" | "tool" | "repo";
  priceModel: "free";
  categories: string[];
  tags: string[];
  roles: string[];
  languages: string[];
};

export type IngestQuestion = {
  kind: "question";
  key: string;
  sourcePath: string;
  title: string;
  externalUrl: string;
  difficulty: "easy" | "medium" | "hard";
  topicId: string;
  patternId: string;
  listMemberships: QuestionListId[];
};

export type IngestRoadmapNode = {
  key: string;
  title: string;
  directAnswer: string;
  children: IngestRoadmapNode[];
};

export type IngestRoadmap = {
  kind: "roadmap";
  key: string;
  sourcePath: string;
  title: string;
  description: string;
  roleId: string;
  topicId: string | null;
  root: IngestRoadmapNode;
};

export type IngestRecord = IngestListing | IngestQuestion | IngestRoadmap;

export type RejectionReason =
  | "unsafe-url"
  | "link-only-target"
  | "unmapped-taxonomy"
  | "invalid-record"
  | "duplicate"
  | "duplicate-other-source"
  | "unknown-registry-value";

export type Rejection = { key: string; reason: RejectionReason };

export type ParseResult = { records: IngestRecord[]; rejections: Rejection[] };

// ── Attribution payload ─────────────────────────────────────────────────

/** Full attribution stored with each derived record's provenance row. */
export type AttributionPayload = {
  workTitle: string;
  author: string;
  repositoryUrl: string;
  sourceUrl: string;
  sourcePath: string;
  sourceCommit: string;
  licenseId: string;
  licenseName: string;
  licenseUrl: string;
  /** The license text that must accompany the material. */
  licenseText: string;
  licenseSha256: string;
  modificationNote: string;
  section: IngestionSection;
};

/** The bounded eight-key attribution object stored on each entity row. */
export type EntityAttribution = {
  sourceUrl: string;
  party: string;
  notice: string;
  licenseSnapshotHash: string;
  acquisitionMethod: "github-api";
  contentHash: string;
  modificationNote: string;
  section: IngestionSection;
};

export function repositoryUrl(definition: AcquisitionSourceDefinition): string {
  return `https://github.com/${definition.owner}/${definition.repo}`;
}

export function sourceFileUrl(
  definition: IngestionSourceDefinition,
  commit: string,
  path: string,
  kind: "blob" | "tree" = "blob",
): string {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${repositoryUrl(definition)}/${kind}/${commit}/${encoded}`;
}

export function requiredLicenseText(
  definition: IngestionSourceDefinition,
  verbatimLicense: string,
): string {
  const text = definition.requiredNotice ?? verbatimLicense.trim();
  if (text.length === 0 || text.length > INGESTION_LIMITS.maxNoticeLength) {
    throw new IngestionError(
      "license-mismatch",
      "Required license notice is missing or too long to render",
    );
  }
  return text;
}

export function buildAttribution(
  definition: AcquisitionSourceDefinition,
  input: {
    commit: string;
    sourcePath: string;
    sourceUrl: string;
    contentHash: string;
    licenseName: string;
    licenseUrl: string;
    licenseText: string;
    licenseSha256: string;
  },
): { payload: AttributionPayload; entity: EntityAttribution } {
  const payload: AttributionPayload = {
    workTitle: definition.workTitle,
    author: definition.creator,
    repositoryUrl: repositoryUrl(definition),
    sourceUrl: input.sourceUrl,
    sourcePath: input.sourcePath,
    sourceCommit: input.commit,
    licenseId: definition.licenseId,
    licenseName: input.licenseName,
    licenseUrl: input.licenseUrl,
    licenseText: input.licenseText,
    licenseSha256: input.licenseSha256,
    modificationNote: definition.modificationNote,
    section: definition.section,
  };
  return {
    payload,
    entity: {
      sourceUrl: input.sourceUrl,
      party: definition.creator,
      notice: input.licenseText,
      licenseSnapshotHash: input.licenseSha256,
      acquisitionMethod: "github-api",
      contentHash: input.contentHash,
      modificationNote: definition.modificationNote,
      section: definition.section,
    },
  };
}

// ── Health ──────────────────────────────────────────────────────────────

/** A source is stale when no run succeeded within this window. */
export const INGESTION_STALE_AFTER_HOURS = 8 * 24;
export const INGESTION_MAX_ATTEMPTS = 3;
export const INGESTION_BACKOFF_MS = 30_000;

export function isIngestionStale(
  lastSuccessAt: Date | null,
  now: Date = new Date(),
): boolean {
  return (
    !lastSuccessAt ||
    now.getTime() - lastSuccessAt.getTime() >
      INGESTION_STALE_AFTER_HOURS * 3_600_000
  );
}

/** Keeps stored and returned error text short and free of URLs or tokens. */
export function sanitizeErrorSummary(message: string): string {
  return message
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(
      /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
      "<token>",
    )
    .replace(/\b[Bb]earer\s+\S+/g, "Bearer <token>")
    .replace(/postgres(ql)?:\/\/\S+/g, "<database-url>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}
