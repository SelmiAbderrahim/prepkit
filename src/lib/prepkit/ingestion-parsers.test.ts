import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { INGESTION_SOURCES, IngestionError } from "./ingestion";
import {
  type SourceFiles,
  isYamlMap,
  parseSafeYaml,
  parseSource,
} from "./ingestion-parsers";

const fixtureRoot = path.join(process.cwd(), "src/test/fixtures/ingestion");
const fixture = (name: string) =>
  readFile(path.join(fixtureRoot, name), "utf8");
const input = (
  files: Record<string, string>,
  metadataPaths: string[] = [],
): SourceFiles => ({
  commit: "0123456789abcdef0123456789abcdef01234567",
  files: new Map(Object.entries(files)),
  metadataPaths,
});

describe("restricted YAML parser", () => {
  it("parses mappings, sequences, item maps, comments, quotes, and block scalars", () => {
    const parsed = parseSafeYaml(
      `---\nroot:\n  - plain\n  - name: "quoted" # note\n    children:\n      - nested\n`,
    );
    expect(isYamlMap(parsed)).toBe(true);
    expect(parsed).toMatchObject({ entries: [["root", expect.any(Array)]] });
    expect(parseSafeYaml("folded: >\n  first\n  second")).toMatchObject({
      entries: [["folded", "first second"]],
    });
    expect(parseSafeYaml("literal: |\n  one\n  two")).toMatchObject({
      entries: [["literal", "one\ntwo"]],
    });
    expect(isYamlMap("value")).toBe(false);
  });

  it.each([
    ["a:\n\tbad: value", "Tabs"],
    ["a: &anchor value", "anchors"],
    ["a: [one, two]", "flow"],
    ["a: value\n---\nb: value", "mapping key"],
    ["a:\n   bad: value\n  next: value", "Unexpected indentation"],
    ["not a mapping", "Expected a mapping key"],
  ])("refuses unsafe YAML: %s", (yaml, message) => {
    expect(() => parseSafeYaml(yaml)).toThrowError(
      expect.objectContaining({ message: expect.stringContaining(message) }),
    );
  });

  it("enforces line, depth, and node caps", () => {
    expect(() =>
      parseSafeYaml("a: 1\nb: 2", { maxLines: 1, maxDepth: 4, maxNodes: 10 }),
    ).toThrowError(IngestionError);
    expect(() =>
      parseSafeYaml("a:\n  b:\n    c: d", {
        maxLines: 10,
        maxDepth: 1,
        maxNodes: 20,
      }),
    ).toThrowError(
      expect.objectContaining({ message: "YAML nesting is too deep" }),
    );
    expect(() =>
      parseSafeYaml("a: 1\nb: 2", { maxLines: 10, maxDepth: 4, maxNodes: 2 }),
    ).toThrowError(
      expect.objectContaining({ message: "YAML file has too many nodes" }),
    );
    expect(parseSafeYaml("# only a comment")).toBe("");
  });

  it("covers empty sequence items, root sequences, sibling sequences, and trailing-content rejection", () => {
    expect(parseSafeYaml("-\n  child: value\n- final")).toEqual([
      { entries: [["child", "value"]] },
      "final",
    ]);
    expect(parseSafeYaml("key:\n- one\n- two")).toMatchObject({
      entries: [["key", ["one", "two"]]],
    });
    expect(parseSafeYaml("key:\nnext: value")).toMatchObject({
      entries: [
        ["key", ""],
        ["next", "value"],
      ],
    });
    expect(parseSafeYaml("key:")).toMatchObject({ entries: [["key", ""]] });
    expect(parseSafeYaml("empty: |\n")).toMatchObject({
      entries: [["empty", ""]],
    });
    expect(parseSafeYaml("empty: |\n\n")).toMatchObject({
      entries: [["empty", ""]],
    });
    expect(parseSafeYaml("first: |\n  text\nnext: value")).toMatchObject({
      entries: [
        ["first", "text"],
        ["next", "value"],
      ],
    });
    expect(parseSafeYaml("-")).toEqual([""]);
    expect(() => parseSafeYaml("- one\n  unexpected: value")).toThrowError(
      expect.objectContaining({
        message: expect.stringContaining("Unexpected"),
      }),
    );
    expect(() =>
      parseSafeYaml("-\n  -\n    - value", {
        maxLines: 10,
        maxDepth: 1,
        maxNodes: 20,
      }),
    ).toThrowError(
      expect.objectContaining({ message: "YAML nesting is too deep" }),
    );
    expect(() => parseSafeYaml("- name: value\n  - invalid")).toThrowError(
      expect.objectContaining({
        message: expect.stringContaining("Unexpected"),
      }),
    );
    expect(() =>
      parseSafeYaml("key:\n- value", {
        maxLines: 10,
        maxDepth: 0,
        maxNodes: 20,
      }),
    ).toThrowError(
      expect.objectContaining({ message: "YAML nesting is too deep" }),
    );
    expect(() => parseSafeYaml("value: ...")).toThrowError(
      expect.objectContaining({
        message: "Multiple YAML documents are not allowed",
      }),
    );
  });
});

describe("one parser per approved source", () => {
  it("parses system-design Markdown and metadata-only Anki names", async () => {
    const markdown = await fixture("system-design.md");
    const result = parseSource(
      "system-design-primer",
      input(
        {
          "solutions/system_design/pastebin/README.md": markdown,
          "bad.md": "no heading",
        },
        [
          "resources/flash_cards/System Design.apkg",
          "resources/flash_cards/OO Design.apkg",
          "resources/flash_cards/.apkg",
        ],
      ),
    );
    expect(result.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "listing",
          title: "Design a paste service",
          description: expect.stringContaining("Clarify requirements"),
        }),
        expect.objectContaining({
          title: "System design flash cards: System Design",
          type: "tool",
        }),
        expect.objectContaining({ tags: ["object-oriented-design"] }),
      ]),
    );
    expect(result.rejections).toContainEqual({
      key: "exercise:bad.md",
      reason: "invalid-record",
    });

    const fallbacks = parseSource(
      "system-design-primer",
      input({
        "solutions/system_design/prose/README.md":
          "# Prose\n\nThis paragraph is deliberately long enough to become the exercise summary without step headings.",
        "solutions/system_design/title/README.md": "# Title only",
      }),
    );
    expect(
      fallbacks.records
        .filter((record) => record.kind === "listing")
        .map((record) => record.description),
    ).toEqual([
      expect.stringContaining("paragraph is deliberately long"),
      expect.stringContaining("System design exercise"),
    ]);
  });

  it("parses Grind 75 JSON, maps taxonomy, and rejects malformed, unsafe, duplicate, and unmapped rows", async () => {
    const sourcePath = INGESTION_SOURCES["tech-interview-handbook"]
      .fetchPaths[0] as string;
    const recorded = parseSource(
      "tech-interview-handbook",
      input({ [sourcePath]: await fixture("grind-75.json") }),
    );
    expect(recorded.records).toEqual([
      expect.objectContaining({
        title: "Two Sum",
        topicId: "arrays",
        listMemberships: ["grind_75"],
      }),
    ]);
    expect(recorded.rejections).toContainEqual({
      key: "grind75:unknown",
      reason: "unmapped-taxonomy",
    });
    const rows = {
      g: [
        {
          slug: "bad-difficulty",
          title: "Bad",
          url: "https://leetcode.com/problems/bad/",
          difficulty: "expert",
          topic: "array",
        },
        {
          slug: "wrong-host",
          title: "Wrong",
          url: "https://example.org/problems/wrong/",
          difficulty: "easy",
          topic: "array",
        },
        {
          slug: "link-only",
          title: "No",
          url: "https://neetcode.io/problems/no",
          difficulty: "easy",
          topic: "array",
        },
        {
          slug: "dupe",
          title: "Duplicate",
          url: "https://leetcode.com/problems/dupe/",
          difficulty: "easy",
          topic: "array",
        },
        {
          slug: "dupe",
          title: "Duplicate",
          url: "https://leetcode.com/problems/dupe/",
          difficulty: "easy",
          topic: "array",
        },
      ],
    };
    const result = parseSource(
      "tech-interview-handbook",
      input({ [sourcePath]: JSON.stringify(rows) }),
    );
    expect(result.rejections.map((r) => r.reason)).toEqual(
      expect.arrayContaining([
        "invalid-record",
        "link-only-target",
        "duplicate",
      ]),
    );
    expect(() =>
      parseSource("tech-interview-handbook", input({ [sourcePath]: "{" })),
    ).toThrowError(expect.objectContaining({ code: "parse-failed" }));
    expect(() =>
      parseSource("tech-interview-handbook", input({ [sourcePath]: "[]" })),
    ).toThrowError(expect.objectContaining({ code: "parse-failed" }));
    expect(() =>
      parseSource("tech-interview-handbook", input({})),
    ).toThrowError(expect.objectContaining({ code: "parse-failed" }));
  });

  it("parses JavaScript algorithm Markdown with sanitization and taxonomy", () => {
    const result = parseSource(
      "javascript-algorithms",
      input({
        "src/algorithms/graph/bellman-ford/README.md":
          "# Bellman-Ford\n\n<script>bad()</script> A sufficiently long explanation of shortest graph paths for interview review.",
        "src/data-structures/linked-list/README.md":
          "# Linked List\n\nA sufficiently long explanation of linked lists and their operations.",
        "missing-heading/README.md": "Paragraph only",
      }),
    );
    expect(result.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          categories: ["algorithms"],
          tags: ["graphs"],
          languages: ["javascript"],
        }),
        expect.objectContaining({
          categories: ["data-structures"],
          tags: ["linked-lists"],
        }),
      ]),
    );
    expect(result.records[0]).toMatchObject({
      description: expect.not.stringContaining("bad()"),
    });
    expect(result.rejections).toContainEqual({
      key: "readme:missing-heading/README.md",
      reason: "invalid-record",
    });
  });

  it("parses book Markdown including authors, formats, archives and unsafe targets", () => {
    const sourcePath = INGESTION_SOURCES["free-programming-books"]
      .fetchPaths[0] as string;
    const result = parseSource(
      "free-programming-books",
      input({
        [sourcePath]:
          "### Algorithms & Data Structures\n- [Algorithms](https://example.org/book) - Ada Example (PDF, EPUB) *(archived)*\n- [Private](https://127.0.0.1/book) - Nobody (PDF)\n- [Roadmap](https://roadmap.sh/backend)\n### Not approved\n- [Ignored](https://example.org/ignored)\n",
      }),
    );
    expect(result.records).toEqual([
      expect.objectContaining({
        title: "Algorithms",
        categories: ["algorithms"],
        description: expect.stringContaining("Authors: Ada Example"),
      }),
    ]);
    expect(result.records[0]).toMatchObject({
      description: expect.stringContaining("PDF, EPUB"),
    });
    expect(result.records[0]).toMatchObject({
      description: expect.stringContaining("archived"),
    });
    expect(result.rejections.map((r) => r.reason)).toEqual([
      "unsafe-url",
      "link-only-target",
    ]);
    expect(() => parseSource("free-programming-books", input({}))).toThrowError(
      expect.objectContaining({ code: "parse-failed" }),
    );

    const sparse = parseSource(
      "free-programming-books",
      input({
        [sourcePath]:
          "### Database\nThis is not an entry.\n- [Plain](https://example.org/plain)\n- [<script>x</script>](https://example.org/empty)\n## reset\n- [Ignored](https://example.org/ignored)\n",
      }),
    );
    expect(sparse.records[0]).toMatchObject({
      title: "Plain",
      categories: ["data-engineering"],
      description: expect.not.stringContaining("Authors:"),
    });
    expect(sparse.rejections).toContainEqual({
      key: "book:Database:https://example.org/empty",
      reason: "invalid-record",
    });
  });

  it("parses NeetCode tables while copying only allowlisted fields and LeetCode links", () => {
    const sourcePath = INGESTION_SOURCES["neetcode-150-blind-75"]
      .fetchPaths[0] as string;
    const markdown =
      "## Sections\n### Arrays & Hashing\n| # | Title | LeetCode | Difficulty | Solution |\n| - | - | - | - | - |\n| 1 | [Two Sum](https://neetcode.io/solutions/two-sum) [Blind] | [LeetCode](https://leetcode.com/problems/two-sum/) | Easy | secret body |\n| 2 | [Bad](https://neetcode.io/solutions/bad) | [Elsewhere](https://example.org/bad) | Medium | copied? |\n### Unknown\n| 3 | [No map](https://neetcode.io/x) | [LeetCode](https://leetcode.com/problems/no-map/) | Easy | x |\n";
    const result = parseSource(
      "neetcode-150-blind-75",
      input({ [sourcePath]: markdown }),
    );
    expect(result.records).toEqual([
      expect.objectContaining({
        title: "Two Sum",
        externalUrl: "https://leetcode.com/problems/two-sum/",
        listMemberships: ["blind_75", "neetcode_150"],
      }),
    ]);
    expect(JSON.stringify(result.records)).not.toContain("secret body");
    expect(result.rejections.map((r) => r.reason)).toEqual(
      expect.arrayContaining(["invalid-record", "unmapped-taxonomy"]),
    );
    expect(() => parseSource("neetcode-150-blind-75", input({}))).toThrowError(
      expect.objectContaining({ code: "parse-failed" }),
    );

    const malformed = parseSource(
      "neetcode-150-blind-75",
      input({
        [sourcePath]:
          "## Sections\n### Arrays & Hashing\n| # | Title | LeetCode | Difficulty |\n| - | - | - | - |\n| 1 | [**](https://neetcode.io/x) | [LeetCode](https://leetcode.com/problems/x/) | Expert |\n## End\n| 2 | [Ignored](x) | [LeetCode](https://leetcode.com/problems/y/) | Easy |",
      }),
    );
    expect(malformed.records).toEqual([]);
    expect(malformed.rejections).toContainEqual({
      key: "neetcode150:x",
      reason: "invalid-record",
    });
    const shortRows = parseSource(
      "neetcode-150-blind-75",
      input({
        [sourcePath]:
          "## Sections\n### Arrays & Hashing\n|\n| 1 | [Only title](x) |\n| 2 | [No difficulty](x) | [LeetCode](https://leetcode.com/problems/no-difficulty/)",
      }),
    );
    expect(shortRows.rejections).toContainEqual({
      key: "neetcode150:no-difficulty",
      reason: "invalid-record",
    });
  });

  it("parses deterministic YAML roadmaps and enforces shape and node caps", async () => {
    const definition = INGESTION_SOURCES["data-engineering-roadmap"];
    const yaml = await fixture("data-roadmap.yaml");
    const files = Object.fromEntries(
      definition.fetchPaths.map((p) => [p, yaml]),
    );
    const result = parseSource("data-engineering-roadmap", input(files));
    expect(result.records).toHaveLength(2);
    // Prompt 62 P1-30: both DataBurst roadmaps are for data engineers.
    expect(
      result.records.map((r) => (r.kind === "roadmap" ? r.roleId : null)),
    ).toEqual(["data-engineer", "data-engineer"]);
    expect(result.records[0]).toMatchObject({
      kind: "roadmap",
      roleId: "data-engineer",
      root: { title: "Data Engineering", children: expect.any(Array) },
    });
    const invalid = Object.fromEntries(
      definition.fetchPaths.map((p) => [p, "- one\n- two"]),
    );
    expect(
      parseSource("data-engineering-roadmap", input(invalid)).rejections,
    ).toHaveLength(2);
    expect(() =>
      parseSource(
        "data-engineering-roadmap",
        input({ [definition.fetchPaths[0] as string]: yaml }),
      ),
    ).toThrowError(expect.objectContaining({ code: "parse-failed" }));

    const stringTree = Object.fromEntries(
      definition.fetchPaths.map((p) => [p, "Data Engineering: one, two"]),
    );
    expect(
      parseSource("data-engineering-roadmap", input(stringTree)).records[0],
    ).toMatchObject({
      title: "Data Engineering roadmap",
      root: { children: [], directAnswer: expect.stringContaining("one, two") },
    });

    const mappedTree = Object.fromEntries(
      definition.fetchPaths.map((p) => [
        p,
        "Roadmap:\n  - Stage:\n      - Child\n  - <script>x</script>",
      ]),
    );
    expect(
      parseSource("data-engineering-roadmap", input(mappedTree)).records[0],
    ).toMatchObject({
      root: {
        children: [{ title: "Stage", children: [{ title: "Child" }] }],
      },
    });

    const blankRoot = Object.fromEntries(
      definition.fetchPaths.map((p) => [p, '"<script>x</script>": value']),
    );
    expect(
      parseSource("data-engineering-roadmap", input(blankRoot)).rejections,
    ).toHaveLength(2);

    const oversized = `Roadmap:\n${Array.from(
      { length: 401 },
      (_, index) => `  - Node ${index}`,
    ).join("\n")}`;
    expect(() =>
      parseSource(
        "data-engineering-roadmap",
        input(
          Object.fromEntries(definition.fetchPaths.map((p) => [p, oversized])),
        ),
      ),
    ).toThrowError(expect.objectContaining({ code: "limit-exceeded" }));
  });

  it("puts Coding Interview University only in the share-alike roadmap partition", () => {
    const definition = INGESTION_SOURCES["coding-interview-university"];
    const sourcePath = definition.fetchPaths[0] as string;
    const result = parseSource(
      "coding-interview-university",
      input({
        [sourcePath]:
          "## Data Structures\n- ### Arrays\n- ### <script>x</script>\n- ### Arrays\n## Unselected\n- ### Ignored",
      }),
    );
    expect(definition.section).toBe("share-alike");
    expect(definition.licenseId).toBe("cc-by-sa-4.0");
    expect(result.records[0]).toMatchObject({
      kind: "roadmap",
      roleId: "software-engineer",
      description: expect.stringContaining("CC BY-SA 4.0"),
    });
    const roadmap = result.records[0];
    expect(roadmap?.kind).toBe("roadmap");
    if (roadmap?.kind === "roadmap") {
      expect(roadmap.root.children[0]?.title).toBe("Data Structures");
      expect(
        roadmap.root.children[0]?.children.map((node) => node.title),
      ).toEqual(["Arrays", "Arrays"]);
      expect(roadmap.root.children[0]?.children[1]?.key).toContain("#2");
    }
    expect(() =>
      parseSource(
        "coding-interview-university",
        input({ [sourcePath]: "## Not selected" }),
      ),
    ).toThrowError(expect.objectContaining({ code: "parse-failed" }));
    expect(() =>
      parseSource("coding-interview-university", input({})),
    ).toThrowError(expect.objectContaining({ code: "parse-failed" }));

    const oversized = `## Data Structures\n${Array.from(
      { length: 400 },
      (_, index) => `- ### Topic ${index}`,
    ).join("\n")}`;
    expect(() =>
      parseSource(
        "coding-interview-university",
        input({ [sourcePath]: oversized }),
      ),
    ).toThrowError(expect.objectContaining({ code: "limit-exceeded" }));
  });

  it("enforces the global parsed-record cap", () => {
    const sourcePath = INGESTION_SOURCES["tech-interview-handbook"]
      .fetchPaths[0] as string;
    const row = (index: number) => ({
      slug: `q-${index}`,
      title: `Question ${index}`,
      url: `https://leetcode.com/problems/q-${index}/`,
      difficulty: "easy",
      topic: "array",
    });
    const groups = Object.fromEntries(
      Array.from({ length: 6 }, (_, group) => [
        `group-${group}`,
        Array.from({ length: 200 }, (_, index) => row(group * 200 + index)),
      ]),
    );
    expect(() =>
      parseSource(
        "tech-interview-handbook",
        input({ [sourcePath]: JSON.stringify(groups) }),
      ),
    ).toThrowError(expect.objectContaining({ code: "limit-exceeded" }));
  });
});

describe("catalog expansion", () => {
  it("reads language book files, preserves legacy identities, and deduplicates canonical destinations", () => {
    const result = parseSource(
      "free-programming-books",
      input({
        "books/free-programming-books-subjects.md":
          "### Algorithms & Data Structures\n* [Existing book](https://example.org/existing) - Author (PDF)",
        "books/free-programming-books-langs.md": `### Python
* [Python primer](https://example.org/python) - Ada Author (HTML)
#### Django
* [Python web](https://example.org/python-web)
### <a id="csharp"></a>C\\#
* [C Sharp](https://example.org/csharp)
### JavaScript
* [Existing book](https://example.org/existing)
### Unmapped language
* [Unmapped book](https://example.org/unmapped)`,
      }),
    );
    expect(result.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "book:Algorithms & Data Structures:https://example.org/existing",
        }),
        expect.objectContaining({
          title: "Python primer",
          languages: ["python"],
          roles: expect.arrayContaining(["software-engineer"]),
          description: expect.stringContaining("Ada Author"),
        }),
        expect.objectContaining({ title: "Python web", languages: ["python"] }),
        expect.objectContaining({ title: "C Sharp", languages: ["csharp"] }),
      ]),
    );
    expect(
      result.records.filter(
        (r) => r.kind === "listing" && r.url === "https://example.org/existing",
      ),
    ).toHaveLength(1);
    expect(result.records.some((r) => r.title === "Unmapped book")).toBe(false);
    // Prompt 62 P1-24: the type comes from the source file. Both ingested
    // files are Free Programming Books' book lists, so every entry is a book.
    for (const record of result.records)
      expect(record).toMatchObject({
        kind: "listing",
        type: "book",
        sourcePath: expect.stringMatching(/^books\/free-programming-books-/),
      });
  });

  it("extracts bounded additional repository prose without code, images, or reference lists", () => {
    const result = parseSource(
      "javascript-algorithms",
      input({
        "src/algorithms/string/example/README.md": `# Example

This opening paragraph explains a string algorithm for practice.

## How it works

This second paragraph describes the algorithm's behavior and tradeoffs.

\`\`\`js
console.log("PRIVATE CODE");
\`\`\`

![diagram](https://example.org/image.png)

## References

An external source's description must not become our summary.`,
      }),
    );
    const record = result.records[0];
    expect(record).toMatchObject({
      description: expect.stringContaining("second paragraph"),
    });
    expect(record).toMatchObject({
      description: expect.not.stringContaining("PRIVATE CODE"),
    });
    expect(record).toMatchObject({
      description: expect.not.stringContaining("external source"),
    });
  });
});

describe("expanded question taxonomy", () => {
  it("maps linked-list, stack, heap, and backtracking questions to their explicit patterns", () => {
    const result = parseSource(
      "tech-interview-handbook",
      input({
        "apps/website/contents/_components/QuestionGroups.json": JSON.stringify(
          {
            group: ["linked-list", "stack", "heap", "backtracking"].map(
              (topic) => ({
                slug: topic,
                title: topic,
                url: `https://leetcode.com/problems/${topic}/`,
                difficulty: "easy",
                topic,
              }),
            ),
          },
        ),
      }),
    );
    // Guide pages are absent from this question-only fixture.
    expect(
      result.rejections.filter((r) => !r.key.startsWith("guide:")),
    ).toEqual([]);
    expect(result.records.filter((r) => r.kind === "question")).toEqual([
      expect.objectContaining({
        topicId: "linked-lists",
        patternId: "linked-lists",
      }),
      expect.objectContaining({ topicId: "stacks", patternId: "stacks" }),
      expect.objectContaining({ topicId: "heaps", patternId: "heaps" }),
      expect.objectContaining({
        topicId: "backtracking",
        patternId: "backtracking",
      }),
    ]);
  });
});

describe("reviewed guide pages (prompt 60)", () => {
  it("uses the reviewed URL and taxonomy, front-matter summaries, and rejects missing files", () => {
    const result = parseSource(
      "open-source-guides",
      input({
        "_articles/how-to-contribute.md":
          '---\ntitle: How to Contribute to Open Source\ndescription: "Want to contribute to open source? A guide to making open source contributions, for first-timers and veterans."\nkeywords: [a, b]\n---\n\nBody text that should not become the summary because front matter has one.\n',
      }),
    );
    const listing = result.records.find(
      (r) => r.key === "guide:_articles/how-to-contribute.md",
    );
    expect(listing).toMatchObject({
      kind: "listing",
      title: "How to Contribute to Open Source",
      url: "https://opensource.guide/how-to-contribute/",
      categories: ["behavioral"],
      tags: ["behavioral"],
      description: expect.stringContaining("for first-timers and veterans"),
    });
    // Every other selected article is absent from this fixture.
    expect(result.rejections.length).toBe(7);
    expect(new Set(result.rejections.map((r) => r.reason))).toEqual(
      new Set(["invalid-record"]),
    );
  });

  it("copies no question text from title-only question collections", () => {
    const result = parseSource(
      "front-end-interview-questions",
      input({
        "src/questions/coding-questions.md":
          "---\ntitle: Coding Questions\nlayout: layouts/page.njk\n---\n\nQuestion: What will be the output of the code below?\n",
      }),
    );
    const listing = result.records.find(
      (r) => r.key === "guide:src/questions/coding-questions.md",
    );
    expect(listing).toMatchObject({
      description:
        "Coding Questions in Front-end Developer Interview Questions.",
      url: "https://h5bp.org/Front-end-Developer-Interview-Questions/questions/coding-questions/",
    });
    expect(JSON.stringify(result.records)).not.toContain("What will be");
  });

  it("reads the first body paragraph without MDX imports or admonitions", () => {
    const result = parseSource(
      "front-end-interview-handbook",
      input({
        "website/contents/trivia.md":
          "---\ntitle: Quiz/trivia questions in front end interviews\ndescription: Master coding trivia with promotional copy.\n---\n\nimport X from './x';\n\n:::info Latest version\n\nPromotional pointer text that is long enough to be picked up.\n\n:::\n\nTrivia-style questions are usually found in the first few stages of an interview.\n",
      }),
    );
    expect(
      result.records.find((r) => r.key === "guide:website/contents/trivia.md"),
    ).toMatchObject({
      description: expect.stringMatching(/^Trivia-style questions/),
      url: "https://www.frontendinterviewhandbook.com/trivia",
    });
  });
});
