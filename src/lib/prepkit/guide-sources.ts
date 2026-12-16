/**
 * Reviewed guide-page selections (prompt 60).
 *
 * Each entry names one repository-owned Markdown file at the pinned commit
 * and the public page that renders it. The canonical URL is checked with
 * HEAD requests only; the rendered site is never fetched. Taxonomy values are
 * PrepKit editorial associations and use only existing registry IDs. Adding
 * a page here is a reviewed change that also updates the license ledger and
 * the repository recordings.
 */

export type GuidePage = {
  path: string;
  url: string;
  type?: "resource" | "repo";
  /**
   * Summary origin: the front-matter description (falling back to the first
   * paragraph), the first body paragraph, or no source text at all. Question
   * collections use `title` so no question text is copied.
   */
  summary?: "front-matter" | "body" | "title";
  categories: string[];
  tags?: string[];
  roles?: string[];
  languages?: string[];
};

const TIH = "https://www.techinterviewhandbook.org";
const TIH_CONTENTS = "apps/website/contents";
const behavioral = {
  categories: ["behavioral"],
  tags: ["behavioral"],
  roles: ["software-engineer"],
};
const tih = (
  id: string,
  taxonomy: Omit<GuidePage, "path" | "url">,
): GuidePage => ({
  path: `${TIH_CONTENTS}/${id}.md`,
  url: `${TIH}/${id}/`,
  // Cheatsheet front matter repeats one template; the introduction is specific.
  ...(id.startsWith("algorithms/") ? { summary: "body" as const } : {}),
  ...taxonomy,
});
const coding = (
  categories: string[],
  tags: string[] = [],
): Omit<GuidePage, "path" | "url"> => ({
  categories,
  tags,
  roles: ["software-engineer"],
});

const TECH_INTERVIEW_HANDBOOK: GuidePage[] = [
  tih("behavioral-interview", behavioral),
  tih("behavioral-interview-questions", behavioral),
  tih("behavioral-interview-rubrics", behavioral),
  tih("behavioral-interview-senior-candidates", behavioral),
  tih("self-introduction", behavioral),
  tih("final-questions", behavioral),
  tih("algorithms/array", coding(["data-structures"], ["arrays"])),
  tih("algorithms/binary", coding(["algorithms"], ["bit-manipulation"])),
  tih(
    "algorithms/dynamic-programming",
    coding(["algorithms"], ["dynamic-programming"]),
  ),
  tih("algorithms/geometry", coding(["algorithms"], ["mathematics"])),
  tih(
    "algorithms/graph",
    coding(["algorithms", "data-structures"], ["graphs"]),
  ),
  tih("algorithms/hash-table", coding(["data-structures"])),
  tih("algorithms/heap", coding(["data-structures"], ["heaps"])),
  tih("algorithms/interval", coding(["algorithms"], ["intervals"])),
  tih("algorithms/linked-list", coding(["data-structures"], ["linked-lists"])),
  tih("algorithms/math", coding(["algorithms"], ["mathematics"])),
  tih("algorithms/matrix", coding(["data-structures"], ["arrays"])),
  tih("algorithms/queue", coding(["data-structures"])),
  tih("algorithms/recursion", coding(["algorithms"], ["recursion"])),
  tih(
    "algorithms/sorting-searching",
    coding(["algorithms"], ["binary-search"]),
  ),
  tih("algorithms/stack", coding(["data-structures"], ["stacks"])),
  tih("algorithms/string", coding(["data-structures"], ["strings"])),
  tih("algorithms/tree", coding(["data-structures"], ["trees"])),
  tih("algorithms/trie", coding(["data-structures"], ["trees"])),
  tih("algorithms/study-cheatsheet", coding(["algorithms", "data-structures"])),
  tih("coding-interview-cheatsheet", coding(["algorithms"])),
  tih("coding-interview-prep", coding(["algorithms"])),
  tih("coding-interview-rubrics", coding(["algorithms"])),
  tih("coding-interview-study-plan", coding(["algorithms", "data-structures"])),
  tih("coding-interview-techniques", coding(["algorithms"])),
  tih("programming-languages-for-coding-interviews", {
    ...coding(["algorithms"]),
    languages: ["cplusplus", "java", "javascript", "python"],
  }),
  tih("mock-interviews", coding(["algorithms"])),
  tih("best-practice-questions", coding(["algorithms", "data-structures"])),
  tih("system-design", {
    categories: ["system-design"],
    tags: ["system-design"],
    roles: ["software-engineer", "backend-engineer"],
  }),
  tih("software-engineering-interview-guide", coding(["algorithms"])),
];

const OSG = "https://opensource.guide";
const osg = (
  slug: string,
  roles: string[] = ["software-engineer"],
): GuidePage => ({
  path: `_articles/${slug}.md`,
  url: `${OSG}/${slug}/`,
  categories: ["behavioral"],
  tags: ["behavioral"],
  roles,
});
const OPEN_SOURCE_GUIDES: GuidePage[] = [
  osg("how-to-contribute"),
  osg("building-community"),
  osg("leadership-and-governance", [
    "software-engineer",
    "engineering-manager",
  ]),
  osg("code-of-conduct"),
  osg("best-practices"),
  osg("maintaining-balance-for-open-source-maintainers"),
  osg("accessibility-best-practices-for-your-project", [
    "software-engineer",
    "frontend-engineer",
  ]),
  osg("starting-a-project"),
];

const PLAYBOOK = "https://microsoft.github.io/code-with-engineering-playbook";
/** `docs/<path>.md` renders at `<path>/`; a README renders at its directory. */
const pb = (
  file: string,
  taxonomy: Omit<GuidePage, "path" | "url">,
): GuidePage => ({
  path: `docs/${file}`,
  url: `${PLAYBOOK}/${file.replace(/(?:^|\/)README\.md$/, "").replace(/\.md$/, "")}/`.replace(
    /\/\/$/,
    "/",
  ),
  ...taxonomy,
});
const team = (roles: string[] = ["software-engineer"]) => ({
  categories: ["behavioral"],
  tags: ["behavioral"],
  roles,
});
const design = (
  roles: string[] = ["software-engineer", "backend-engineer"],
) => ({
  categories: ["system-design"],
  tags: ["system-design"],
  roles,
});
const sre = [
  "site-reliability-engineer",
  "devops-engineer",
  "backend-engineer",
];
const testing = (roles: string[] = ["software-engineer"]) => ({
  categories: [],
  tags: [],
  roles,
});
const ml = {
  categories: ["data-engineering"],
  tags: [],
  roles: ["ml-engineer"],
};
const ENGINEERING_PLAYBOOK: GuidePage[] = [
  pb("agile-development/team-agreements/working-agreement.md", team()),
  pb("agile-development/team-agreements/team-manifesto.md", team()),
  pb(
    "agile-development/advanced-topics/collaboration/why-collaboration.md",
    team(),
  ),
  pb("agile-development/advanced-topics/collaboration/teaming-up.md", team()),
  pb(
    "agile-development/advanced-topics/collaboration/virtual-collaboration.md",
    team(),
  ),
  pb(
    "agile-development/advanced-topics/collaboration/social-question.md",
    team(),
  ),
  pb("agile-development/async-collaboration-checklist.md", team()),
  pb("agile-development/ceremonies.md", team()),
  pb("agile-development/advanced-topics/backlog-management/minimal-slices.md", {
    ...team(),
    summary: "title",
  }),
  pb(
    "agile-development/advanced-topics/backlog-management/risk-management.md",
    team(),
  ),
  pb("engineering-feedback/README.md", team()),
  pb("engineering-feedback/feedback-guidance.md", team()),
  pb("engineering-feedback/feedback-examples.md", team()),
  pb("code-reviews/process-guidance/author-guidance.md", {
    ...team(),
    summary: "title",
  }),
  pb("code-reviews/process-guidance/reviewer-guidance.md", team()),
  pb("code-reviews/inclusion-in-code-review.md", {
    ...team(),
    summary: "title",
  }),
  pb("design/design-reviews/decision-log/README.md", team()),
  pb("design/design-reviews/recipes/async-design-reviews.md", team()),
  pb(
    "non-functional-requirements/accessibility.md",
    team(["software-engineer", "frontend-engineer"]),
  ),
  pb("ml-and-ai-projects/responsible-ai.md", team(["ml-engineer"])),
  pb("design/design-reviews/README.md", design()),
  pb("design/design-reviews/trade-studies/README.md", design()),
  pb("design/design-patterns/rest-api-design-guidance.md", design()),
  pb(
    "design/design-patterns/non-functional-requirements-capture-guide.md",
    design(),
  ),
  pb("design/design-patterns/data-heavy-design-guidance.md", {
    categories: ["system-design", "data-engineering"],
    tags: ["system-design", "databases"],
    roles: ["backend-engineer", "data-engineer"],
  }),
  pb("design/exception-handling.md", design()),
  pb("design/diagram-types/sequence-diagrams.md", design()),
  pb("non-functional-requirements/availability.md", design(sre)),
  pb("non-functional-requirements/capacity.md", design(sre)),
  pb("non-functional-requirements/disaster-recovery.md", design(sre)),
  pb("non-functional-requirements/data-integrity.md", {
    categories: ["system-design"],
    tags: ["system-design", "databases"],
    roles: ["backend-engineer", "data-engineer"],
  }),
  pb("non-functional-requirements/maintainability.md", design()),
  pb("non-functional-requirements/performance.md", design()),
  pb("non-functional-requirements/reliability.md", design(sre)),
  pb("non-functional-requirements/scalability.md", design(sre)),
  pb("observability/README.md", design(sre)),
  pb("observability/log-vs-metric-vs-trace.md", design(sre)),
  pb("observability/pillars/logging.md", design(sre)),
  pb("observability/pillars/metrics.md", design(sre)),
  pb("observability/alerting.md", design(sre)),
  pb("observability/correlation-id.md", design(sre)),
  pb("observability/microservices.md", design(sre)),
  pb(
    "security/threat-modelling.md",
    design(["software-engineer", "backend-engineer"]),
  ),
  pb(
    "CI-CD/continuous-integration.md",
    testing(["devops-engineer", "software-engineer"]),
  ),
  pb(
    "CI-CD/continuous-delivery.md",
    testing(["devops-engineer", "site-reliability-engineer"]),
  ),
  pb("automated-testing/README.md", testing()),
  pb("automated-testing/unit-testing/README.md", testing()),
  pb("automated-testing/unit-testing/mocking.md", testing()),
  pb("automated-testing/unit-testing/tdd-example.md", testing()),
  pb(
    "automated-testing/integration-testing/README.md",
    testing(["software-engineer", "backend-engineer"]),
  ),
  pb(
    "automated-testing/e2e-testing/README.md",
    testing(["software-engineer", "frontend-engineer"]),
  ),
  pb("automated-testing/cdc-testing/README.md", testing(["backend-engineer"])),
  pb(
    "automated-testing/fault-injection-testing/README.md",
    testing(["site-reliability-engineer", "backend-engineer"]),
  ),
  pb(
    "automated-testing/performance-testing/README.md",
    testing(["backend-engineer", "site-reliability-engineer"]),
  ),
  pb(
    "automated-testing/performance-testing/load-testing.md",
    testing(["backend-engineer", "site-reliability-engineer"]),
  ),
  pb("automated-testing/test-planning.md", testing()),
  pb("observability/pillars/tracing.md", design(sre)),
  pb("observability/pillars/dashboard.md", design(sre)),
  pb("observability/best-practices.md", design(sre)),
  pb("observability/pitfalls.md", design(sre)),
  pb("non-functional-requirements/privacy/data-handling.md", {
    categories: ["data-engineering"],
    tags: ["databases"],
    roles: ["data-engineer", "backend-engineer"],
  }),
  pb(
    "non-functional-requirements/internationalization.md",
    testing(["frontend-engineer", "full-stack-engineer"]),
  ),
  pb(
    "non-functional-requirements/usability.md",
    testing(["frontend-engineer", "full-stack-engineer"]),
  ),
  pb(
    "source-control/git-guidance/README.md",
    testing(["software-engineer", "devops-engineer"]),
  ),
  pb("design/diagram-types/component-diagrams.md", design()),
  pb("design/diagram-types/class-diagrams.md", {
    categories: ["system-design"],
    tags: ["object-oriented-design"],
    roles: ["software-engineer", "backend-engineer"],
  }),
  pb(
    "CI-CD/dev-sec-ops/secrets-management/README.md",
    testing(["devops-engineer", "backend-engineer"]),
  ),
  pb("automated-testing/unit-testing/why-unit-tests.md", testing()),
  pb(
    "automated-testing/smoke-testing/README.md",
    testing(["software-engineer", "devops-engineer"]),
  ),
  pb(
    "automated-testing/shadow-testing/README.md",
    testing(["site-reliability-engineer", "backend-engineer"]),
  ),
  pb(
    "automated-testing/synthetic-monitoring-tests/README.md",
    testing(["site-reliability-engineer", "devops-engineer"]),
  ),
  pb(
    "automated-testing/ui-testing/README.md",
    testing(["frontend-engineer", "software-engineer"]),
  ),
  pb("ml-and-ai-projects/testing-data-science-and-mlops-code.md", ml),
  pb("ml-and-ai-projects/data-exploration.md", {
    ...ml,
    roles: ["ml-engineer", "data-engineer"],
  }),
  pb("ml-and-ai-projects/model-experimentation.md", ml),
  pb("ml-and-ai-projects/ml-model-checklist.md", { ...ml, summary: "title" }),
];

const FEIH = "https://www.frontendinterviewhandbook.com";
/** `slug` is the page's own front-matter route when it differs from its id. */
const feih = (
  id: string,
  categories: string[] = [],
  tags: string[] = [],
  slug = id,
): GuidePage => ({
  path: `website/contents/${id}.md`,
  url: `${FEIH}/${slug}`,
  // Front matter carries promotional copy for a separate paid product.
  summary: "body",
  categories,
  tags,
  roles: ["frontend-engineer"],
  languages: ["javascript"],
});
const FRONT_END_INTERVIEW_HANDBOOK: GuidePage[] = [
  feih("introduction"),
  feih("javascript-questions"),
  feih("css-questions"),
  feih("html-questions"),
  feih(
    "javascript-utility-function",
    [],
    [],
    "coding/javascript-utility-function",
  ),
  feih(
    "build-front-end-user-interfaces",
    [],
    [],
    "coding/build-front-end-user-interfaces",
  ),
  feih("algorithms", ["algorithms"], [], "coding/algorithms"),
  feih("front-end-system-design", ["system-design"], ["system-design"]),
  feih(
    "front-end-system-design-applications",
    ["system-design"],
    ["system-design"],
    "front-end-system-design/applications",
  ),
  // Its first paragraph only points to a paid product.
  {
    ...feih(
      "front-end-system-design-ui-components",
      ["system-design"],
      ["system-design"],
      "front-end-system-design/ui-components",
    ),
    summary: "front-matter",
  },
  feih("trivia"),
];

const DS4B =
  "https://github.com/microsoft/Data-Science-For-Beginners/blob/main";
const ds4b = (
  dir: string,
  extra: Partial<Omit<GuidePage, "path" | "url">> = {},
): GuidePage => ({
  path: `${dir}/README.md`,
  url: `${DS4B}/${dir}/README.md`,
  categories: ["data-engineering"],
  tags: [],
  roles: ["data-engineer"],
  ...extra,
});
const DATA_SCIENCE_FOR_BEGINNERS: GuidePage[] = [
  ds4b("1-Introduction/01-defining-data-science"),
  ds4b("1-Introduction/02-ethics"),
  ds4b("1-Introduction/03-defining-data"),
  ds4b("1-Introduction/04-stats-and-probability", {
    roles: ["data-engineer", "ml-engineer"],
    tags: ["mathematics"],
  }),
  ds4b("2-Working-With-Data/05-relational-databases", {
    tags: ["databases", "sql"],
    languages: ["sql"],
  }),
  ds4b("2-Working-With-Data/06-non-relational", { tags: ["databases"] }),
  ds4b("2-Working-With-Data/07-python", { languages: ["python"] }),
  ds4b("2-Working-With-Data/08-data-preparation", { languages: ["python"] }),
  ds4b("4-Data-Science-Lifecycle/14-Introduction"),
  ds4b("4-Data-Science-Lifecycle/15-analyzing"),
  ds4b("4-Data-Science-Lifecycle/16-communication", { summary: "title" }),
  ds4b("5-Data-Science-In-Cloud/17-Introduction"),
  ds4b("6-Data-Science-In-Wild/20-Real-World-Examples"),
];

const H5BP =
  "https://h5bp.org/Front-end-Developer-Interview-Questions/questions";
const h5bp = (name: string): GuidePage => ({
  path: `src/questions/${name}.md`,
  url: `${H5BP}/${name}/`,
  summary: "title",
  categories: [],
  tags: [],
  roles: ["frontend-engineer"],
  languages: ["javascript"],
});
const FRONT_END_INTERVIEW_QUESTIONS: GuidePage[] = [
  h5bp("general-questions"),
  h5bp("html-questions"),
  h5bp("css-questions"),
  h5bp("javascript-questions"),
  h5bp("coding-questions"),
];

const DSI =
  "https://github.com/alexeygrigorev/data-science-interviews/blob/master";
const DATA_SCIENCE_INTERVIEWS: GuidePage[] = [
  {
    path: "theory.md",
    url: `${DSI}/theory.md`,
    summary: "title",
    categories: ["data-engineering"],
    tags: [],
    roles: ["ml-engineer"],
  },
  {
    path: "technical.md",
    url: `${DSI}/technical.md`,
    summary: "title",
    categories: ["data-engineering"],
    tags: ["sql"],
    roles: ["data-engineer", "ml-engineer"],
    languages: ["python", "sql"],
  },
];

const REVERSE_INTERVIEW: GuidePage[] = [
  {
    path: "README.md",
    url: "https://github.com/viraptor/reverse-interview",
    type: "repo",
    categories: ["behavioral"],
    tags: ["behavioral"],
    roles: ["software-engineer"],
  },
];

export const GUIDE_PAGES = {
  "tech-interview-handbook": TECH_INTERVIEW_HANDBOOK,
  "open-source-guides": OPEN_SOURCE_GUIDES,
  "engineering-playbook": ENGINEERING_PLAYBOOK,
  "front-end-interview-handbook": FRONT_END_INTERVIEW_HANDBOOK,
  "data-science-for-beginners": DATA_SCIENCE_FOR_BEGINNERS,
  "front-end-interview-questions": FRONT_END_INTERVIEW_QUESTIONS,
  "data-science-interviews": DATA_SCIENCE_INTERVIEWS,
  "reverse-interview": REVERSE_INTERVIEW,
} as const satisfies Record<string, readonly GuidePage[]>;
export type GuideSourceId = keyof typeof GUIDE_PAGES;

export const guidePaths = (id: GuideSourceId) =>
  GUIDE_PAGES[id].map((page) => page.path);
