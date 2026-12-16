import { z } from "zod";

import { GUIDE_PAGES, type GuideSourceId } from "./guide-sources";
import {
  INGESTION_LIMITS,
  INGESTION_SOURCES,
  type IngestListing,
  type IngestQuestion,
  type IngestRecord,
  type IngestRoadmap,
  type IngestRoadmapNode,
  IngestionError,
  type IngestionSourceDefinition,
  type IngestionSourceId,
  type ParseResult,
  type QuestionListId,
  type Rejection,
  type RejectionReason,
  cleanTitle,
  isPermanentlyLinkOnly,
  markdownToPlainText,
  safePublicHttpsUrl,
  sourceFileUrl,
} from "./ingestion";
import type { RoleId } from "./registries";

/**
 * Per-source parsers. Every parser receives already hash-verified text at a
 * pinned commit and returns typed records plus explicit rejections. Parsers
 * never execute, import, or evaluate repository content: YAML is read by a
 * restricted subset parser, JSON by `JSON.parse` plus a strict schema, and
 * Markdown by line-oriented extraction followed by plain-text sanitizing.
 */

export type SourceFiles = {
  commit: string;
  /** Fetched text keyed by repository path. */
  files: ReadonlyMap<string, string>;
  /** Metadata-only tree paths (never fetched). */
  metadataPaths: readonly string[];
};

// ── Restricted YAML subset ──────────────────────────────────────────────

export type YamlMap = { entries: Array<[string, YamlValue]> };
export type YamlValue = string | YamlValue[] | YamlMap;

export function isYamlMap(value: YamlValue): value is YamlMap {
  return typeof value === "object" && !Array.isArray(value);
}

/**
 * Parses block mappings, block sequences, plain or quoted scalars, and `|`/`>`
 * block scalars. Anchors, aliases, tags, flow collections, multiple
 * documents, and tabs are refused, so a hostile file cannot trigger alias
 * expansion or type coercion.
 */
export function parseSafeYaml(
  source: string,
  limits = { maxLines: 5_000, maxDepth: 12, maxNodes: 4_000 },
): YamlValue {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > limits.maxLines) fail("YAML file has too many lines");
  let index = 0;
  let nodes = 0;

  function fail(message: string): never {
    throw new IngestionError("parse-failed", message);
  }
  function ignorable(line: string) {
    const trimmed = line.trim();
    return trimmed === "" || trimmed.startsWith("#");
  }
  function skip() {
    while (index < lines.length && ignorable(lines[index] as string))
      index += 1;
  }
  function indentOf(line: string) {
    const match = /^( *)(\t?)/.exec(line);
    if (match?.[2]) fail("Tabs are not allowed in YAML indentation");
    return (match?.[1] as string).length;
  }
  function count() {
    nodes += 1;
    if (nodes > limits.maxNodes) fail("YAML file has too many nodes");
  }
  function stripComment(value: string) {
    const hash = value.search(/\s#/);
    return (hash >= 0 ? value.slice(0, hash) : value).trim();
  }
  function scalar(raw: string): string {
    count();
    const value = stripComment(raw);
    if (value === "---" || value === "...")
      fail("Multiple YAML documents are not allowed");
    if (/^[&*!%@`[{]/.test(value)) {
      fail("YAML anchors, aliases, tags, and flow collections are not allowed");
    }
    const quoted = /^(['"])([\s\S]*)\1$/.exec(value);
    return quoted ? (quoted[2] as string) : value;
  }
  function splitKey(text: string): { key: string; value: string } | null {
    const match =
      /^([^\s#&*!|>'"[{\-][^:]*?|"[^"]+"|'[^']+'):(?:\s+(.*))?$/.exec(text);
    if (!match) return null;
    return {
      key: (match[1] as string).replace(/^(['"])(.*)\1$/, "$2").trim(),
      value: (match[2] ?? "").trim(),
    };
  }
  function blockScalar(style: string, keyIndent: number): string {
    const collected: string[] = [];
    while (index < lines.length) {
      const line = lines[index] as string;
      if (line.trim() !== "" && indentOf(line) <= keyIndent) break;
      collected.push(line);
      index += 1;
    }
    while (collected.length && collected[collected.length - 1]?.trim() === "") {
      collected.pop();
    }
    const common = Math.min(
      ...collected.filter((l) => l.trim() !== "").map((l) => indentOf(l)),
    );
    const body = collected.map((l) => l.slice(common));
    count();
    return style.startsWith(">")
      ? body.join(" ").trim()
      : body.join("\n").trim();
  }
  function valueAfterKey(
    value: string,
    keyIndent: number,
    depth: number,
  ): YamlValue {
    if (/^[|>][+-]?$/.test(value)) {
      index += 1;
      return blockScalar(value, keyIndent);
    }
    index += 1;
    if (value !== "") return scalar(value);
    skip();
    if (index >= lines.length) return "";
    const next = lines[index] as string;
    const nextIndent = indentOf(next);
    const trimmed = next.trim();
    if (nextIndent > keyIndent) return node(nextIndent, depth + 1);
    if (
      nextIndent === keyIndent &&
      (trimmed === "-" || trimmed.startsWith("- "))
    ) {
      return sequence(keyIndent, depth + 1);
    }
    return "";
  }
  function mapEntries(map: YamlMap, indent: number, depth: number) {
    for (;;) {
      skip();
      if (index >= lines.length) return;
      const line = lines[index] as string;
      const current = indentOf(line);
      if (current < indent) return;
      if (current > indent) fail(`Unexpected indentation at line ${index + 1}`);
      const trimmed = line.trim();
      if (trimmed === "-" || trimmed.startsWith("- ")) return;
      const pair = splitKey(trimmed);
      if (!pair) fail(`Expected a mapping key at line ${index + 1}`);
      count();
      map.entries.push([pair.key, valueAfterKey(pair.value, indent, depth)]);
    }
  }
  function sequence(indent: number, depth: number): YamlValue[] {
    if (depth > limits.maxDepth) fail("YAML nesting is too deep");
    const items: YamlValue[] = [];
    for (;;) {
      skip();
      if (index >= lines.length) break;
      const line = lines[index] as string;
      const current = indentOf(line);
      const trimmed = line.trim();
      if (
        current !== indent ||
        !(trimmed === "-" || trimmed.startsWith("- "))
      ) {
        if (current > indent)
          fail(`Unexpected indentation at line ${index + 1}`);
        break;
      }
      const rest = trimmed === "-" ? "" : trimmed.slice(2).trim();
      if (rest === "") {
        index += 1;
        skip();
        items.push(
          index < lines.length
            ? node(indentOf(lines[index] as string), depth + 1)
            : "",
        );
        continue;
      }
      const pair = splitKey(rest);
      if (pair) {
        const itemIndent = indent + 2;
        const map: YamlMap = { entries: [] };
        count();
        map.entries.push([
          pair.key,
          valueAfterKey(pair.value, itemIndent, depth + 1),
        ]);
        mapEntries(map, itemIndent, depth + 1);
        items.push(map);
      } else {
        index += 1;
        items.push(scalar(rest));
      }
    }
    return items;
  }
  function node(indent: number, depth: number): YamlValue {
    if (depth > limits.maxDepth) fail("YAML nesting is too deep");
    skip();
    const trimmed = (lines[index] as string).trim();
    if (trimmed === "-" || trimmed.startsWith("- "))
      return sequence(indent, depth);
    const map: YamlMap = { entries: [] };
    mapEntries(map, indent, depth);
    return map;
  }

  skip();
  if ((lines[index] ?? "").trim() === "---") index += 1;
  skip();
  if (index >= lines.length) return "";
  const root = node(indentOf(lines[index] as string), 0);
  skip();
  return root;
}

// ── Taxonomy mapping ────────────────────────────────────────────────────
// Only IDs from the prompt 09 registries and the prompt 15 question-pattern
// registry are used. Anything without an exact mapping is rejected, never
// guessed; adding vocabulary belongs to the registry owners.

type TopicPattern = { topicId: string; patternId: string };

const GRIND_TOPICS: Record<string, TopicPattern> = {
  array: { topicId: "arrays", patternId: "arrays" },
  "hash-table": { topicId: "arrays", patternId: "arrays" },
  matrix: { topicId: "arrays", patternId: "arrays" },
  "binary-search": { topicId: "binary-search", patternId: "binary-search" },
  "binary-tree": { topicId: "trees", patternId: "trees" },
  "binary-search-tree": { topicId: "trees", patternId: "trees" },
  trie: { topicId: "trees", patternId: "trees" },
  graph: { topicId: "graphs", patternId: "graphs" },
  "dynamic-programming": {
    topicId: "dynamic-programming",
    patternId: "dynamic-programming",
  },
};

Object.assign(GRIND_TOPICS, {
  binary: { topicId: "bit-manipulation", patternId: "bit-manipulation" },
  string: { topicId: "strings", patternId: "strings" },
  "linked-list": { topicId: "linked-lists", patternId: "linked-lists" },
  stack: { topicId: "stacks", patternId: "stacks" },
  heap: { topicId: "heaps", patternId: "heaps" },
  recursion: { topicId: "recursion", patternId: "recursion" },
  backtracking: { topicId: "backtracking", patternId: "backtracking" },
  interval: { topicId: "intervals", patternId: "intervals" },
});

const NEETCODE_SECTIONS: Record<string, TopicPattern> = {
  "arrays & hashing": { topicId: "arrays", patternId: "arrays" },
  "two pointers": { topicId: "two-pointers", patternId: "two-pointers" },
  "binary search": { topicId: "binary-search", patternId: "binary-search" },
  "sliding window": { topicId: "sliding-window", patternId: "sliding-window" },
  trees: { topicId: "trees", patternId: "trees" },
  tries: { topicId: "trees", patternId: "trees" },
  graphs: { topicId: "graphs", patternId: "graphs" },
  "advanced graphs": { topicId: "graphs", patternId: "graphs" },
  "1-d dp": {
    topicId: "dynamic-programming",
    patternId: "dynamic-programming",
  },
  "2-d dp": {
    topicId: "dynamic-programming",
    patternId: "dynamic-programming",
  },
};

Object.assign(NEETCODE_SECTIONS, {
  stack: { topicId: "stacks", patternId: "stacks" },
  "linked list": { topicId: "linked-lists", patternId: "linked-lists" },
  "heap / priority queue": { topicId: "heaps", patternId: "heaps" },
  backtracking: { topicId: "backtracking", patternId: "backtracking" },
  intervals: { topicId: "intervals", patternId: "intervals" },
  greedy: { topicId: "greedy", patternId: "greedy" },
  "math & geometry": { topicId: "mathematics", patternId: "mathematics" },
  "bit manipulation": {
    topicId: "bit-manipulation",
    patternId: "bit-manipulation",
  },
});

const JS_ALGORITHM_TAGS: Record<string, string> = {
  "linked-list": "linked-lists",
  "doubly-linked-list": "linked-lists",
  heap: "heaps",
  "priority-queue": "heaps",
  tree: "trees",
  trie: "trees",
  graph: "graphs",
  string: "strings",
  "binary-search": "binary-search",
};

const FPB_SECTIONS: Record<string, BookSection> = {
  "Algorithms & Data Structures": { category: "algorithms", tags: [] },
  "Competitive Programming": { category: "algorithms", tags: [] },
  "Software Architecture": {
    category: "system-design",
    tags: ["system-design"],
  },
  Database: { category: "data-engineering", tags: ["databases"] },
};

type BookSection = {
  category?: string;
  tags: string[];
  languages?: string[];
  roles?: string[];
};
const FPB_LANGUAGES: Record<string, BookSection> = {
  Python: { tags: [], languages: ["python"] },
  JavaScript: { tags: [], languages: ["javascript"] },
  TypeScript: { tags: [], languages: ["typescript"] },
  Java: { tags: [], languages: ["java"] },
  "C#": { tags: [], languages: ["csharp"] },
  "C++": { tags: [], languages: ["cplusplus"] },
  Go: { tags: [], languages: ["go"] },
  Rust: { tags: [], languages: ["rust"] },
  Kotlin: { tags: [], languages: ["kotlin"] },
  Swift: { tags: [], languages: ["swift"] },
  "SQL (implementation agnostic)": {
    category: "data-engineering",
    tags: ["sql", "databases"],
    languages: ["sql"],
  },
};
Object.assign(FPB_SECTIONS, {
  "Artificial Intelligence": {
    category: "data-engineering",
    tags: [],
    roles: ["ml-engineer"],
  },
  "Machine Learning": {
    category: "data-engineering",
    tags: [],
    roles: ["ml-engineer"],
  },
  "Data Science": {
    category: "data-engineering",
    tags: [],
    roles: ["data-engineer"],
  },
  "Cloud Computing": {
    category: "system-design",
    tags: ["system-design"],
    roles: ["devops-engineer"],
  },
  Containers: {
    category: "system-design",
    tags: [],
    roles: ["devops-engineer"],
  },
  Networking: {
    category: "system-design",
    tags: ["networking"],
    roles: ["backend-engineer", "site-reliability-engineer"],
  },
  "Operating Systems": { category: "system-design", tags: ["concurrency"] },
  "Parallel Programming": { category: "system-design", tags: ["concurrency"] },
  "Object Oriented Programming": {
    category: "system-design",
    tags: ["object-oriented-design"],
  },
  "Computer Science": { category: "algorithms", tags: [] },
  "Professional Development": {
    category: "behavioral",
    tags: ["behavioral"],
  },
});

const CIU_SECTIONS = new Set([
  "Algorithmic complexity / Big-O / Asymptotic analysis",
  "Data Structures",
  "More Knowledge",
  "Trees",
  "Sorting",
  "Graphs",
  "Even More Knowledge",
  "System Design, Scalability, Data Handling",
  "Final Review",
]);

// ── Helpers ─────────────────────────────────────────────────────────────

class Collector {
  records: IngestRecord[] = [];
  rejections: Rejection[] = [];
  #keys = new Set<string>();

  reject(key: string, reason: RejectionReason) {
    this.rejections.push({ key: key.slice(0, 300), reason });
  }

  add(record: IngestRecord) {
    if (this.#keys.has(record.key)) {
      this.reject(record.key, "duplicate");
      return;
    }
    if (this.records.length >= INGESTION_LIMITS.maxRecordsPerSource) {
      throw new IngestionError(
        "limit-exceeded",
        "Source produced too many records",
      );
    }
    this.#keys.add(record.key);
    this.records.push(record);
  }

  result(): ParseResult {
    return { records: this.records, rejections: this.rejections };
  }
}

function outboundUrl(
  collector: Collector,
  key: string,
  raw: string,
): string | null {
  if (isPermanentlyLinkOnly({ url: raw })) {
    collector.reject(key, "link-only-target");
    return null;
  }
  const safe = safePublicHttpsUrl(raw);
  if (!safe) collector.reject(key, "unsafe-url");
  return safe;
}

function leetCodeUrl(
  collector: Collector,
  key: string,
  raw: string,
): string | null {
  const safe = outboundUrl(collector, key, raw);
  if (!safe) return null;
  if (!/^(www\.)?leetcode\.com$/.test(new URL(safe).hostname)) {
    collector.reject(key, "invalid-record");
    return null;
  }
  return safe;
}

function difficultyOf(raw: string): "easy" | "medium" | "hard" | null {
  const value = raw.trim().toLowerCase();
  return value === "easy" || value === "medium" || value === "hard"
    ? value
    : null;
}

function firstHeading(markdown: string): string | null {
  const match = /^#\s+(.+)$/m.exec(markdown);
  return match?.[1] ? cleanTitle(match[1]) : null;
}

/** First descriptive paragraph, skipping headings, images, notes, and lists. */
function firstParagraph(markdown: string): string | null {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, "\n");
  for (const block of withoutCode.split(/\n\s*\n/)) {
    const trimmed = block.trim();
    if (
      !trimmed ||
      /^#/.test(trimmed) ||
      /^!\[/.test(trimmed) ||
      /^[|<>-]/.test(trimmed) ||
      /^\*?\*?_?note\b/i.test(trimmed.replace(/^[*_]+/, "")) ||
      /^\d+[.)]\s/.test(trimmed) ||
      /^[*+]\s/.test(trimmed)
    ) {
      continue;
    }
    const text = markdownToPlainText(
      trimmed,
      INGESTION_LIMITS.maxExcerptLength,
    );
    if (text.length >= 40) return text;
  }
  return null;
}

/** Repository prose only; stop before external references and exclude non-prose blocks. */
function repositorySummary(markdown: string): string | null {
  const text =
    markdown.split(
      /^#{1,6}\s+(?:references?|resources?|further reading|useful links)\b/im,
    )[0] ?? "";
  const paragraphs = text
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, "\n")
    .split(/\n\s*\n/)
    .filter((block) => {
      const value = block.trim();
      return (
        value &&
        !/^(?:#|!\[|[|<>-]|[*+]\s|\d+[.)]\s)/.test(value) &&
        !/^note\b/i.test(value.replace(/^[*_]+/, ""))
      );
    })
    .map((block) => markdownToPlainText(block, 1200))
    .filter((block) => block.length >= 40)
    .slice(0, 3);
  return paragraphs.length
    ? markdownToPlainText(paragraphs.join(" "), 1200)
    : null;
}

function nodeAnswer(
  title: string,
  parent: string | null,
  roadmap: string,
  detail: string[],
) {
  const where = parent
    ? `“${title}” is a step under ${parent} in the ${roadmap}.`
    : `The ${roadmap} starts with “${title}”.`;
  const covers = detail.length
    ? ` It covers ${detail.slice(0, 8).join(", ")}${detail.length > 8 ? ", and more" : ""}.`
    : "";
  return markdownToPlainText(`${where}${covers}`, 1_000);
}

function countNodes(node: IngestRoadmapNode): number {
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

function uniqueChildKey(used: Map<string, number>, base: string) {
  const seen = used.get(base) ?? 0;
  used.set(base, seen + 1);
  return seen ? `${base}#${seen + 1}` : base;
}

/** Summarizes a primer exercise by its step headings, falling back to prose. */
function exerciseSummary(
  definition: IngestionSourceDefinition,
  title: string,
  markdown: string,
): string {
  const steps = [...markdown.matchAll(/^##\s+Step\s+\d+:\s*(.+)$/gm)]
    .map((match) => cleanTitle(match[1] as string))
    .filter(Boolean);
  if (steps.length) {
    return markdownToPlainText(
      `A worked system design exercise from “${definition.workTitle}”. Steps: ${steps.join("; ")}.`,
      INGESTION_LIMITS.maxExcerptLength,
    );
  }
  return (
    firstParagraph(markdown) ??
    `System design exercise “${title}” from “${definition.workTitle}”.`
  );
}

// ── Source parsers ──────────────────────────────────────────────────────

function parseSystemDesignPrimer(
  definition: IngestionSourceDefinition,
  input: SourceFiles,
): ParseResult {
  const out = new Collector();
  for (const [path, text] of [...input.files].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const key = `exercise:${path}`;
    const title = firstHeading(text);
    if (!title) {
      out.reject(key, "invalid-record");
      continue;
    }
    const directory = path.replace(/\/README\.md$/, "");
    out.add({
      kind: "listing",
      key,
      sourcePath: path,
      title,
      description: exerciseSummary(definition, title, text),
      url: sourceFileUrl(definition, input.commit, directory, "tree"),
      type: "resource",
      priceModel: "free",
      categories: ["system-design"],
      tags: ["system-design"],
      roles: [],
      languages: [],
    });
  }
  for (const path of [...input.metadataPaths].sort()) {
    const name = cleanTitle(path.replace(/^.*\//, "").replace(/\.apkg$/, ""));
    const key = `anki:${path}`;
    if (!name) {
      out.reject(key, "invalid-record");
      continue;
    }
    out.add({
      kind: "listing",
      key,
      sourcePath: path,
      title: `System design flash cards: ${name}`,
      description: `Anki flash-card deck named “${name}”, published in the “${definition.workTitle}” repository. Import it into Anki to review the concepts.`,
      url: sourceFileUrl(definition, input.commit, path),
      type: "tool",
      priceModel: "free",
      categories: ["system-design"],
      tags: [
        /oo design/i.test(name) ? "object-oriented-design" : "system-design",
      ],
      roles: [],
      languages: [],
    });
  }
  return out.result();
}

const grindQuestion = z
  .object({
    slug: z.string().min(1).max(200),
    title: z.string().min(1).max(300),
    url: z.string().min(1).max(2048),
    difficulty: z.string(),
    topic: z.string().min(1).max(80),
  })
  .passthrough();
const grindGroups = z.record(
  z.string().max(80),
  z.array(grindQuestion).max(200),
);

function parseGrind75(input: SourceFiles): ParseResult {
  const out = new Collector();
  const path = INGESTION_SOURCES["tech-interview-handbook"]
    .fetchPaths[0] as string;
  const text = input.files.get(path);
  if (text === undefined)
    throw new IngestionError("parse-failed", "Grind 75 file missing");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new IngestionError("parse-failed", "Grind 75 file is not valid JSON");
  }
  const groups = grindGroups.safeParse(parsed);
  if (!groups.success) {
    throw new IngestionError(
      "parse-failed",
      "Grind 75 file has an unexpected shape",
    );
  }
  for (const question of Object.values(groups.data).flat()) {
    const key = `grind75:${question.slug}`;
    const taxonomy = GRIND_TOPICS[question.topic];
    const difficulty = difficultyOf(question.difficulty);
    const title = cleanTitle(question.title);
    if (!difficulty || !title) {
      out.reject(key, "invalid-record");
      continue;
    }
    if (!taxonomy) {
      out.reject(key, "unmapped-taxonomy");
      continue;
    }
    const url = leetCodeUrl(out, key, question.url);
    if (!url) continue;
    out.add({
      kind: "question",
      key,
      sourcePath: path,
      title,
      externalUrl: url,
      difficulty,
      ...taxonomy,
      listMemberships: ["grind_75"],
    });
  }
  return out.result();
}

function parseJavascriptAlgorithms(
  definition: IngestionSourceDefinition,
  input: SourceFiles,
): ParseResult {
  const out = new Collector();
  for (const [path, text] of [...input.files].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const key = `readme:${path}`;
    const title = firstHeading(text);
    if (!title) {
      out.reject(key, "invalid-record");
      continue;
    }
    const segments = path.split("/");
    const isDataStructure = segments[1] === "data-structures";
    const tags = new Set<string>();
    for (const segment of segments.slice(2, -1)) {
      const tag = JS_ALGORITHM_TAGS[segment];
      if (tag) tags.add(tag);
    }
    out.add({
      kind: "listing",
      key,
      sourcePath: path,
      title,
      description:
        repositorySummary(text) ??
        `${title} explained with a JavaScript implementation in ${definition.workTitle}.`,
      url: sourceFileUrl(
        definition,
        input.commit,
        path.replace(/\/README\.md$/, ""),
        "tree",
      ),
      type: "resource",
      priceModel: "free",
      categories: [isDataStructure ? "data-structures" : "algorithms"],
      tags: [...tags].sort(),
      roles: [],
      languages: ["javascript"],
    });
  }
  return out.result();
}

const BOOK_FORMATS = new Set([
  "PDF",
  "HTML",
  "EPUB",
  "MOBI",
  "ODT",
  "DOCX",
  "LATEX",
  "MARKDOWN",
  "XML",
  "TEXT",
  "TXT",
  "PS",
  "DVI",
  "CHM",
  "AZW3",
  "KINDLE",
]);

function parseFreeProgrammingBooks(input: SourceFiles): ParseResult {
  const out = new Collector();
  const legacyPath = "books/free-programming-books-subjects.md";
  const paths = [legacyPath, "books/free-programming-books-langs.md"];
  if (!input.files.has(legacyPath))
    throw new IngestionError("parse-failed", "Book list missing");
  const seenUrls = new Set<string>();
  for (const path of paths) {
    const text = input.files.get(path);
    if (text === undefined) continue;
    const sections = path === legacyPath ? FPB_SECTIONS : FPB_LANGUAGES;
    let section: string | null = null;
    for (const line of text.split(/\r?\n/)) {
      const heading = /^###\s+(.+)$/.exec(line);
      if (heading) {
        const name = markdownToPlainText(
          (heading[1] as string).replace(/\\#/g, "#"),
          120,
        );
        section = Object.hasOwn(sections, name) ? name : null;
        continue;
      }
      if (/^##?\s/.test(line)) {
        section = null;
        continue;
      }
      if (!section) continue;
      const entry = /^\s*[*-]\s+\[([^\]]+)\]\(([^)\s]+)\)(.*)$/.exec(line);
      if (!entry) continue;
      const mapping = sections[section];
      const rawUrl = entry[2] as string;
      const key =
        path === legacyPath
          ? `book:${section}:${rawUrl}`
          : `book:${path}:${section}:${rawUrl}`;
      const title = cleanTitle(entry[1] as string);
      if (!title || !mapping) {
        out.reject(key, "invalid-record");
        continue;
      }
      const url = outboundUrl(out, key, rawUrl);
      if (!url) continue;
      if (seenUrls.has(url)) {
        out.reject(key, "duplicate");
        continue;
      }
      seenUrls.add(url);
      const rest = entry[3] as string;
      const archived = /archived/i.test(rest);
      const withoutMarkers = rest.replace(/\*\([^)]*\)\*/g, " ");
      const authorsMatch = /^\s*[-–—]\s*([^(]+)/.exec(withoutMarkers);
      const authors = authorsMatch
        ? markdownToPlainText(authorsMatch[1] as string, 200)
        : "";
      const formats = [...withoutMarkers.matchAll(/\(([^)]+)\)/g)]
        .map((m) =>
          (m[1] as string).split(/\s*,\s*/).map((f) => f.trim().toUpperCase()),
        )
        .filter(
          (group) =>
            group.length > 0 && group.every((f) => BOOK_FORMATS.has(f)),
        )
        .flat();
      const parts = [
        `Free book listed under “${section}” in Free Programming Books.`,
      ];
      if (authors) parts.push(`Authors: ${authors}.`);
      if (formats.length)
        parts.push(`Formats: ${[...new Set(formats)].join(", ")}.`);
      if (archived) parts.push("The list links to an archived copy.");
      out.add({
        kind: "listing",
        key,
        sourcePath: path,
        title,
        description: markdownToPlainText(parts.join(" "), 1_000),
        url,
        type: "book",
        priceModel: "free",
        categories: mapping.category ? [mapping.category] : [],
        tags: mapping.tags,
        roles: mapping.roles ?? ["software-engineer"],
        languages: mapping.languages ?? [],
      });
    }
  }
  return out.result();
}

function parseNeetcode150(input: SourceFiles): ParseResult {
  const out = new Collector();
  const path = INGESTION_SOURCES["neetcode-150-blind-75"]
    .fetchPaths[0] as string;
  const text = input.files.get(path);
  if (text === undefined)
    throw new IngestionError("parse-failed", "Problem list missing");
  let inSections = false;
  let section: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^##\s+Sections\s*$/.test(line)) {
      inSections = true;
      continue;
    }
    if (/^##\s/.test(line)) inSections = false;
    const heading = /^###\s+(.+)$/.exec(line);
    if (heading) {
      section = markdownToPlainText(heading[1] as string, 80).toLowerCase();
      continue;
    }
    if (!inSections || !section || !line.startsWith("|")) continue;
    const cells = line.split("|").map((cell) => cell.trim());
    // | # | Title - NeetCode | LeetCode | Difficulty | ...
    const titleCell = cells[2] ?? "";
    const titleMatch = /\[([^\]]+)\]\(/.exec(titleCell);
    const linkMatch = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/.exec(cells[3] ?? "");
    if (!titleMatch || !linkMatch) continue;
    const rawUrl = linkMatch[1] as string;
    const slug = /\/problems\/([a-z0-9-]+)/.exec(rawUrl)?.[1] ?? rawUrl;
    const key = `neetcode150:${slug}`;
    const title = cleanTitle(titleMatch[1] as string);
    const difficulty = difficultyOf(cells[4] ?? "");
    if (!title || !difficulty) {
      out.reject(key, "invalid-record");
      continue;
    }
    const taxonomy = NEETCODE_SECTIONS[section];
    if (!taxonomy) {
      out.reject(key, "unmapped-taxonomy");
      continue;
    }
    const url = leetCodeUrl(out, key, rawUrl);
    if (!url) continue;
    const memberships: QuestionListId[] = ["neetcode_150"];
    if (/\[Blind\]/.test(titleCell)) memberships.unshift("blind_75");
    out.add({
      kind: "question",
      key,
      sourcePath: path,
      title,
      externalUrl: url,
      difficulty,
      ...taxonomy,
      listMemberships: memberships,
    });
  }
  return out.result();
}

function yamlToNodes(
  value: YamlValue,
  parentKey: string,
  parentTitle: string,
  roadmapTitle: string,
): { children: IngestRoadmapNode[]; detail: string[] } {
  const used = new Map<string, number>();
  const children: IngestRoadmapNode[] = [];
  const detail: string[] = [];
  const addNode = (rawTitle: string, childValue: YamlValue | null) => {
    const title = cleanTitle(rawTitle);
    if (!title) return;
    const key = uniqueChildKey(used, `${parentKey}/${title.toLowerCase()}`);
    let grand: IngestRoadmapNode[] = [];
    let grandDetail: string[] = [];
    if (childValue !== null) {
      if (typeof childValue === "string") {
        grandDetail = childValue
          .split(/\n|,/)
          .map((part) => cleanTitle(part))
          .filter(Boolean);
      } else {
        const nested = yamlToNodes(childValue, key, title, roadmapTitle);
        grand = nested.children;
        grandDetail = nested.detail;
      }
    }
    children.push({
      key,
      title,
      directAnswer: nodeAnswer(title, parentTitle, roadmapTitle, grandDetail),
      children: grand,
    });
    detail.push(title);
  };
  if (typeof value === "string") {
    return {
      children,
      detail: value
        .split(/\n|,/)
        .map((p) => cleanTitle(p))
        .filter(Boolean),
    };
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string")
        addNode(item.split("\n")[0] as string, null);
      else if (isYamlMap(item)) {
        for (const [key, child] of item.entries) addNode(key, child);
      }
    }
  } else {
    for (const [key, child] of value.entries) addNode(key, child);
  }
  return { children, detail };
}

/**
 * Prompt 62 P1-30: the role each derived roadmap source is written for.
 * DataBurst's roadmaps cover data engineering; Coding Interview University
 * is a study plan for software engineering interviews. The parsers and the
 * catalog-correction backfill both read this one map.
 */
export const DERIVED_ROADMAP_ROLES = {
  "data-engineering-roadmap": "data-engineer",
  "coding-interview-university": "software-engineer",
} as const satisfies Partial<Record<IngestionSourceId, RoleId>>;

function parseDataEngineeringRoadmap(
  definition: IngestionSourceDefinition,
  input: SourceFiles,
): ParseResult {
  const out = new Collector();
  for (const path of definition.fetchPaths) {
    const text = input.files.get(path);
    const key = `roadmap:${path}`;
    if (text === undefined)
      throw new IngestionError("parse-failed", "Roadmap file missing");
    const parsed = parseSafeYaml(text);
    if (!isYamlMap(parsed) || parsed.entries.length !== 1) {
      out.reject(key, "invalid-record");
      continue;
    }
    const [rootName, rootValue] = parsed.entries[0] as [string, YamlValue];
    const rootTitle = cleanTitle(rootName);
    if (!rootTitle) {
      out.reject(key, "invalid-record");
      continue;
    }
    const title = /roadmap$/i.test(rootTitle)
      ? rootTitle
      : `${rootTitle} roadmap`;
    const nested = yamlToNodes(rootValue, key, rootTitle, title);
    const root: IngestRoadmapNode = {
      key,
      title: rootTitle,
      directAnswer: nodeAnswer(rootTitle, null, title, nested.detail),
      children: nested.children,
    };
    if (countNodes(root) > INGESTION_LIMITS.maxRoadmapNodes) {
      throw new IngestionError("limit-exceeded", "Roadmap has too many nodes");
    }
    out.add({
      kind: "roadmap",
      key,
      sourcePath: path,
      title,
      description: `A roadmap derived from “${definition.workTitle}” by ${definition.creator} (${path}). Topic names and structure come from the source; step summaries are written by PrepKit.`,
      roleId: DERIVED_ROADMAP_ROLES["data-engineering-roadmap"],
      topicId: null,
      root,
    });
  }
  return out.result();
}

function parseCodingInterviewUniversity(
  definition: IngestionSourceDefinition,
  input: SourceFiles,
): ParseResult {
  const out = new Collector();
  const path = definition.fetchPaths[0] as string;
  const text = input.files.get(path);
  if (text === undefined)
    throw new IngestionError("parse-failed", "Study plan missing");
  const title = `${definition.workTitle} study plan`;
  const key = `roadmap:${path}`;
  const sections: IngestRoadmapNode[] = [];
  const sectionKeys = new Map<string, number>();
  let current: { node: IngestRoadmapNode; used: Map<string, number> } | null =
    null;
  for (const line of text.split(/\r?\n/)) {
    const top = /^##\s+(.+)$/.exec(line);
    if (top) {
      const name = cleanTitle(top[1] as string);
      if (CIU_SECTIONS.has(name)) {
        const node: IngestRoadmapNode = {
          key: uniqueChildKey(sectionKeys, `${key}/${name.toLowerCase()}`),
          title: name,
          directAnswer: "",
          children: [],
        };
        sections.push(node);
        current = { node, used: new Map() };
      } else {
        current = null;
      }
      continue;
    }
    const child = /^\s*-\s+#{3,4}\s+(.+)$/.exec(line);
    if (child && current) {
      const name = cleanTitle(child[1] as string);
      if (!name) continue;
      current.node.children.push({
        key: uniqueChildKey(
          current.used,
          `${current.node.key}/${name.toLowerCase()}`,
        ),
        title: name,
        directAnswer: nodeAnswer(name, current.node.title, title, []),
        children: [],
      });
    }
  }
  if (sections.length === 0) {
    throw new IngestionError("parse-failed", "Study plan sections not found");
  }
  for (const section of sections) {
    section.directAnswer = nodeAnswer(
      section.title,
      definition.workTitle,
      title,
      section.children.map((c) => c.title),
    );
  }
  const root: IngestRoadmapNode = {
    key,
    title: definition.workTitle,
    directAnswer: nodeAnswer(
      definition.workTitle,
      null,
      title,
      sections.map((s) => s.title),
    ),
    children: sections,
  };
  if (countNodes(root) > INGESTION_LIMITS.maxRoadmapNodes) {
    throw new IngestionError("limit-exceeded", "Roadmap has too many nodes");
  }
  const roadmap: IngestRoadmap = {
    kind: "roadmap",
    key,
    sourcePath: path,
    title,
    description: `A share-alike roadmap derived from “${definition.workTitle}” by ${definition.creator}, licensed under CC BY-SA 4.0. Section and topic names come from the source; step summaries are written by PrepKit and are also CC BY-SA 4.0.`,
    roleId: DERIVED_ROADMAP_ROLES["coding-interview-university"],
    topicId: null,
    root,
  };
  out.add(roadmap);
  return out.result();
}

/** Single-line `title:` and `description:` scalars from YAML front matter.
 * Nothing else is interpreted, so flow lists and anchors are never parsed. */
export function frontMatter(markdown: string): {
  body: string;
  title: string | null;
  description: string | null;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(markdown);
  if (!match) return { body: markdown, title: null, description: null };
  const field = (name: string) => {
    const line = new RegExp(`^${name}:[ \\t]*(.+)$`, "m").exec(
      match[1] as string,
    );
    const raw = line?.[1]?.trim();
    if (!raw || /^[|>&*!\[{]/.test(raw)) return null;
    return raw.replace(/^(['"])([\s\S]*)\1$/, "$2").replace(/''/g, "'");
  };
  return {
    body: markdown.slice(match[0].length),
    title: field("title"),
    description: field("description"),
  };
}

/** Reviewed guide pages (prompt 60): one listing per selected repository
 * file, using its own title and a bounded summary. The canonical URL comes
 * from the reviewed selection, never from the page body. */
function parseGuidePages(
  definition: IngestionSourceDefinition,
  input: SourceFiles,
  sourceId: GuideSourceId,
): ParseResult {
  const out = new Collector();
  for (const page of [...GUIDE_PAGES[sourceId]].sort((a, b) =>
    a.path.localeCompare(b.path),
  )) {
    const key = `guide:${page.path}`;
    const text = input.files.get(page.path);
    if (text === undefined) {
      out.reject(key, "invalid-record");
      continue;
    }
    const meta = frontMatter(text);
    const body = meta.body
      .replace(/^<head>[\s\S]*?<\/head>\s*$/m, "")
      .replace(/^(?:import|export)\s.*$/gm, "");
    const title = meta.title ? cleanTitle(meta.title) : firstHeading(body);
    if (!title) {
      out.reject(key, "invalid-record");
      continue;
    }
    const origin = page.summary ?? "front-matter";
    const summary =
      origin === "title"
        ? null
        : origin === "front-matter" &&
            meta.description &&
            meta.description.length >= 40
          ? markdownToPlainText(
              meta.description,
              INGESTION_LIMITS.maxExcerptLength,
            )
          : firstParagraph(body.replace(/^:::[\s\S]*?^:::\s*$/gm, ""));
    const url = outboundUrl(out, key, page.url);
    if (!url) continue;
    out.add({
      kind: "listing",
      key,
      sourcePath: page.path,
      title,
      description: summary ?? `${title} in ${definition.workTitle}.`,
      url,
      type: page.type ?? "resource",
      priceModel: "free",
      categories: [...page.categories].sort(),
      tags: [...(page.tags ?? [])].sort(),
      roles: [...(page.roles ?? [])].sort(),
      languages: [...(page.languages ?? [])].sort(),
    });
  }
  return out.result();
}

export function parseSource(
  sourceId: IngestionSourceId,
  input: SourceFiles,
): ParseResult {
  const definition = INGESTION_SOURCES[sourceId];
  switch (sourceId) {
    case "system-design-primer":
      return parseSystemDesignPrimer(definition, input);
    case "tech-interview-handbook": {
      const questions = parseGrind75(input);
      const guides = parseGuidePages(definition, input, sourceId);
      return {
        records: [...questions.records, ...guides.records],
        rejections: [...questions.rejections, ...guides.rejections],
      };
    }
    case "javascript-algorithms":
      return parseJavascriptAlgorithms(definition, input);
    case "free-programming-books":
      return parseFreeProgrammingBooks(input);
    case "neetcode-150-blind-75":
      return parseNeetcode150(input);
    case "data-engineering-roadmap":
      return parseDataEngineeringRoadmap(definition, input);
    case "coding-interview-university":
      return parseCodingInterviewUniversity(definition, input);
    case "open-source-guides":
    case "engineering-playbook":
    case "front-end-interview-handbook":
    case "data-science-for-beginners":
    case "front-end-interview-questions":
    case "data-science-interviews":
    case "reverse-interview":
      return parseGuidePages(definition, input, sourceId);
  }
}

export type { IngestListing, IngestQuestion };
