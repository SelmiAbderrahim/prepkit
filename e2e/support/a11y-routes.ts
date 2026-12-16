/**
 * Prompt 70 V.3: the top 20 routes the axe gate covers, in `en` and `ar`.
 * Paths are locale-less. The slugs exist in the reviewed seed catalog
 * (`catalog-import`, `roadmap-seed`, `original-questions-import`,
 * `roadmap-starter`, role/language/best directory pages). Two families are
 * stand-ins on a catalog without the operator's bulk approvals: topic pages
 * (`/topics/*`) use the topic facet of search, and company process pages
 * use the company AI-policy index; see TESTING.md, "Prompt 70".
 */
export type A11yRoute = { id: string; path: string; member?: boolean };

export const A11Y_ROUTES: readonly A11yRoute[] = [
  { id: "home", path: "/" },
  { id: "search", path: "/search" },
  { id: "search-filtered", path: "/search?type=book" },
  { id: "browse", path: "/browse" },
  { id: "listing", path: "/listings/100-page-python-intro" },
  { id: "roadmaps", path: "/roadmaps" },
  { id: "roadmap", path: "/roadmaps/system-design-fundamentals" },
  { id: "roadmap-finder", path: "/roadmaps/start" },
  { id: "topic", path: "/search?topic=system-design" },
  { id: "language", path: "/languages/python" },
  { id: "company", path: "/companies/ai-policies" },
  { id: "best", path: "/best/algorithms" },
  { id: "questions", path: "/questions" },
  {
    id: "practice-question",
    path: "/questions/practice/db-composite-index-ticket-inbox",
  },
  { id: "help", path: "/help" },
  { id: "faq", path: "/faq" },
  { id: "legal", path: "/legal/privacy" },
  { id: "submit", path: "/submit" },
  { id: "member-overview", path: "/member", member: true },
  { id: "practice-setup", path: "/member/interviews", member: true },
];
