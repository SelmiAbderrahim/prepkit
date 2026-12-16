/**
 * Prompt 61 P3.9: curated search synonyms and query analysis. Browser-safe
 * and shared by the listing search service and the search page.
 *
 * The catalog's licensed descriptions stay in their English source language,
 * so a synonym maps a localized or abbreviated skill name ("dp", "ds&a",
 * "programación dinámica") to the English terms and taxonomy topics that the
 * records actually carry. It never claims coverage the catalog lacks: a
 * synonym only widens matching to records tagged or worded that way.
 */
import type { ProgrammingLanguageId, TopicId } from "./registries";

export type SearchSynonym = {
  /** Stable id. */
  id: string;
  /** Lowercased spellings in the eight locales; matched as whole phrases. */
  aliases: readonly string[];
  /** English term groups: words in a group are ANDed, groups are ORed. */
  terms: readonly (readonly string[])[];
  topics: readonly TopicId[];
  languages?: readonly ProgrammingLanguageId[];
};

export const SEARCH_SYNONYMS = [
  {
    id: "dynamic-programming",
    aliases: [
      "dp",
      "dynamic programming",
      "programación dinámica",
      "programmation dynamique",
      "dynamische programmierung",
      "البرمجة الديناميكية",
      "динамическое программирование",
      "动态规划",
      "動的計画法",
    ],
    terms: [["dynamic", "programming"], ["dp"]],
    topics: ["dynamic-programming"],
  },
  {
    id: "data-structures-algorithms",
    aliases: [
      "ds&a",
      "ds & a",
      "dsa",
      "data structures and algorithms",
      "data structures & algorithms",
      "estructuras de datos y algoritmos",
      "structures de données et algorithmes",
      "datenstrukturen und algorithmen",
      "هياكل البيانات والخوارزميات",
      "структуры данных и алгоритмы",
      "数据结构与算法",
      "データ構造とアルゴリズム",
    ],
    terms: [["data", "structures"], ["algorithms"], ["algorithm"]],
    topics: [
      "arrays",
      "linked-lists",
      "trees",
      "graphs",
      "heaps",
      "binary-search",
      "dynamic-programming",
    ],
  },
  {
    id: "arrays",
    aliases: [
      "array",
      "arrays",
      "arreglos",
      "tableaux",
      "المصفوفات",
      "массивы",
      "数组",
      "配列",
    ],
    terms: [["array"]],
    topics: ["arrays"],
  },
  {
    id: "trees",
    aliases: [
      "tree",
      "trees",
      "binary tree",
      "binary trees",
      "bst",
      "árboles",
      "arbres",
      "bäume",
      "الأشجار",
      "деревья",
      "二叉树",
      "二分木",
      "木構造",
    ],
    terms: [["tree"], ["bst"]],
    topics: ["trees"],
  },
  {
    id: "graphs",
    aliases: [
      "graph",
      "graphs",
      "bfs",
      "dfs",
      "grafos",
      "graphes",
      "graphen",
      "الرسوم البيانية",
      "графы",
      "图论",
      "グラフ",
    ],
    terms: [["graph"], ["bfs"], ["dfs"]],
    topics: ["graphs"],
  },
  {
    id: "binary-search",
    aliases: [
      "binary search",
      "búsqueda binaria",
      "recherche binaire",
      "binäre suche",
      "البحث الثنائي",
      "бинарный поиск",
      "二分查找",
      "二分探索",
    ],
    terms: [["binary", "search"]],
    topics: ["binary-search"],
  },
  {
    id: "heaps",
    aliases: [
      "heap",
      "heaps",
      "priority queue",
      "priority queues",
      "montículos",
      "الكومة",
      "куча",
      "优先队列",
      "ヒープ",
    ],
    terms: [["heap"], ["priority", "queue"]],
    topics: ["heaps"],
  },
  {
    id: "python",
    aliases: ["python", "python3"],
    terms: [["python"]],
    topics: [],
    languages: ["python"],
  },
  // Prompt 62 P1-25: spelling variants of common interview searches.
  // Hyphens are read as spaces, so "system-design" and "two-sum" match too.
  {
    id: "system-design",
    aliases: [
      "system design",
      "systems design",
      "sysdesign",
      "diseño de sistemas",
      "conception de systèmes",
      "conception de système",
      "systemdesign",
      "systementwurf",
      "تصميم الأنظمة",
      "проектирование систем",
      "системный дизайн",
      "系统设计",
      "システム設計",
    ],
    terms: [
      ["system", "design"],
      ["systems", "design"],
    ],
    topics: ["system-design"],
  },
  {
    id: "rate-limiting",
    aliases: [
      "rate limit",
      "rate limits",
      "rate limiter",
      "rate limiters",
      "rate limiting",
      "throttle",
      "throttling",
      "limitación de tasa",
      "limitación de velocidad",
      "limitation de débit",
      "ratenbegrenzung",
      "drosselung",
      "تحديد المعدل",
      "ограничение скорости",
      "ограничение частоты запросов",
      "限流",
      "速率限制",
      "レート制限",
    ],
    terms: [
      ["rate", "limit"],
      ["rate", "limits"],
      ["rate", "limiter"],
      ["rate", "limiting"],
      ["throttl"],
    ],
    topics: [],
  },
  {
    id: "two-sum",
    aliases: ["two sum", "twosum", "2sum", "2 sum"],
    terms: [["two", "sum"]],
    topics: [],
  },
  // Prompt 65: the abbreviation and the variant job titles all lead to the
  // Forward Deployed Engineering subject. A variant title is a search alias
  // only; it does not claim that the jobs are the same.
  {
    id: "forward-deployed-engineering",
    aliases: [
      "fde",
      "fdse",
      "forward deployed",
      "forward deployed engineer",
      "forward deployed engineers",
      "forward deployed engineering",
      "forward deployed software engineer",
      "deployed engineer",
      "deployment strategist",
      "solutions engineer",
      "customer engineer",
      "ingeniero forward deployed",
      "ingénieur forward deployed",
      "مهندس النشر الأمامي",
      "هندسة النشر الأمامي",
      "инженер forward deployed",
      "前线部署工程师",
      "前线部署工程",
      "フォワードデプロイドエンジニア",
      "フォワード・デプロイド・エンジニア",
      "フォワードデプロイドエンジニアリング",
    ],
    terms: [["forward", "deployed"], ["fde"], ["fdse"]],
    topics: ["forward-deployed-engineering"],
  },
] as const satisfies readonly SearchSynonym[];

export type SearchSynonymId = (typeof SEARCH_SYNONYMS)[number]["id"];

/** Words that ask for books; they switch the book penalty off. */
const BOOK_WORDS = new Set([
  "book",
  "books",
  "libro",
  "libros",
  "livre",
  "livres",
  "buch",
  "bücher",
  "كتاب",
  "كتب",
  "книга",
  "книги",
  "книгу",
  "书",
  "书籍",
  "書籍",
]);

/** Han, Hiragana and Katakana spellings have no word spaces. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const WORD_CHAR = /[\p{L}\p{N}]/u;

export function normalizeSearchText(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Normalized text with hyphens and underscores read as word breaks, so
 * "rate-limiter" and "two_sum" match the spaced spellings. */
export function searchPhrase(value: string): string {
  return normalizeSearchText(value.replace(/[-_\u2010-\u2015]+/g, " "));
}

export type QueryAnalysis = {
  /** Remaining word tokens (book words removed when they signal intent). */
  tokens: string[];
  synonyms: SearchSynonym[];
  /** A recognized skill/topic is asked for (a synonym matched). */
  skillIntent: boolean;
  /** The query asks for books. */
  bookIntent: boolean;
};

function findPhrase(text: string, alias: string): number {
  let from = 0;
  for (;;) {
    const at = text.indexOf(alias, from);
    if (at < 0) return -1;
    if (CJK.test(alias)) return at;
    const before = at > 0 ? text[at - 1] : "";
    const after = text[at + alias.length] ?? "";
    if (!WORD_CHAR.test(before ?? "") && !WORD_CHAR.test(after)) return at;
    from = at + 1;
  }
}

/**
 * Split a query into synonym matches (longest alias first, whole phrases)
 * and plain tokens. Bounded: at most 20 tokens, like the search itself.
 */
export function analyzeSearchQuery(query: string): QueryAnalysis {
  let text = searchPhrase(query).slice(0, 160);
  const aliases = SEARCH_SYNONYMS.flatMap((synonym) =>
    synonym.aliases.map((alias) => ({ alias, synonym })),
  ).sort((a, b) => b.alias.length - a.alias.length);
  const matched = new Map<string, SearchSynonym>();
  for (const { alias, synonym } of aliases) {
    const at = findPhrase(text, alias);
    if (at < 0) continue;
    matched.set(synonym.id, synonym);
    text = `${text.slice(0, at)} ${text.slice(at + alias.length)}`;
  }
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const bookIntent = words.some((word) => BOOK_WORDS.has(word));
  // Book words express intent; they are dropped from matching unless they
  // are all the query has ("books" alone still searches for the word).
  const content = words.filter((word) => !BOOK_WORDS.has(word));
  const tokens = (content.length || matched.size ? content : words).slice(
    0,
    20,
  );
  return {
    tokens,
    synonyms: [...matched.values()],
    skillIntent: matched.size > 0,
    bookIntent,
  };
}

function trigrams(value: string): Set<string> {
  const padded = `  ${value} `;
  const grams = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) grams.add(padded.slice(i, i + 3));
  return grams;
}

/** pg_trgm-style similarity of two short strings. */
export function trigramSimilarity(left: string, right: string): number {
  const a = trigrams(left);
  const b = trigrams(right);
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared++;
  return shared / (a.size + b.size - shared || 1);
}

/**
 * "Did you mean" (P3.9): the closest curated spelling for a query that found
 * nothing and named no known skill. Cautious: only a close single phrase is
 * offered, and the entered query is never replaced unless accepted.
 */
export function suggestSearchQuery(query: string): string | null {
  const text = normalizeSearchText(query);
  if (text.length < 3 || text.length > 40) return null;
  if (analyzeSearchQuery(text).skillIntent) return null;
  let best: { alias: string; score: number } | null = null;
  for (const synonym of SEARCH_SYNONYMS)
    for (const alias of synonym.aliases) {
      if (alias.length < 4) continue;
      const score = trigramSimilarity(text, alias);
      if (!best || score > best.score) best = { alias, score };
    }
  return best && best.score >= 0.45 && best.alias !== text ? best.alias : null;
}
