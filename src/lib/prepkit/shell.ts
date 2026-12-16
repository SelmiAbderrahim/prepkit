import { type Locale, prefixLocale } from "@/lib/i18n/config";

import { CATEGORY_REGISTRY, type CategoryId } from "./registries";

/** Product name. It is a proper noun and is never translated. */
export const PREPKIT_BRAND_NAME = "PrepKit";

/** Cookie and localStorage key for the collapsed desktop member sidebar. */
export const SIDEBAR_COLLAPSED_KEY = "pk-sidebar-collapsed";

import { PREPKIT_PATHS } from "./navigation";

export {
  MAX_RETURN_PATH_LENGTH,
  PREPKIT_PATHS,
  SEARCH_FILTER_KEYS,
  SEARCH_QUERY_MAX_LENGTH,
  type SearchFilterKey,
  type SearchParamsInput,
  authFlowHref,
  localizedHref,
  safeReturnPath,
  searchHref,
} from "./navigation";

// ── Member shell ────────────────────────────────────────────────────────────

export const MEMBER_SECTIONS = [
  "saved",
  "progress",
  "interviews",
  "settings",
  "privacy",
  "support",
] as const;
export type MemberSection = (typeof MEMBER_SECTIONS)[number];
/** `roadmaps` opens the public roadmap directory from the member shell. */
export type MemberNavId = "dashboard" | "roadmaps" | MemberSection;

export type MemberNavItem = {
  id: MemberNavId;
  path: string;
  /** Shown in the thumb-reachable mobile tab bar; the rest live in "More". */
  primary: boolean;
};

export const MEMBER_NAV: readonly MemberNavItem[] = [
  { id: "dashboard", path: PREPKIT_PATHS.member, primary: true },
  { id: "saved", path: `${PREPKIT_PATHS.member}/saved`, primary: true },
  { id: "progress", path: `${PREPKIT_PATHS.member}/progress`, primary: true },
  { id: "roadmaps", path: PREPKIT_PATHS.roadmaps, primary: false },
  {
    id: "interviews",
    path: `${PREPKIT_PATHS.member}/interviews`,
    primary: true,
  },
  { id: "settings", path: `${PREPKIT_PATHS.member}/settings`, primary: false },
  { id: "privacy", path: `${PREPKIT_PATHS.member}/privacy`, primary: false },
  { id: "support", path: `${PREPKIT_PATHS.member}/support`, primary: false },
];

export function isMemberSection(value: string): value is MemberSection {
  return (MEMBER_SECTIONS as readonly string[]).includes(value);
}

/** The member overview: where sign-in lands without another destination. */
export function homePathFor(locale: Locale): string {
  return prefixLocale(PREPKIT_PATHS.member, locale);
}

/** Where to land after sign-in: the validated destination, else the home. */
export function landingPathFor(next: string | null, locale: Locale): string {
  return next ?? homePathFor(locale);
}

export type CategoryNavItem = {
  id: CategoryId;
  slug: string;
  nameKey: string;
};

/** Top-level categories from the taxonomy registry, in registry order. */
export function categoryNav(): CategoryNavItem[] {
  return [...CATEGORY_REGISTRY]
    .filter((category) => category.parentId === null)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(({ id, slug, nameKey }) => ({ id, slug, nameKey }));
}

/** next-intl keys are relative to a namespace; registry keys are absolute. */
export function registryMessageKey(nameKey: string): string {
  return nameKey.replace(/^prepkit\.registries\./, "");
}

// ── Breadcrumb rule (prompt 70 P2-9) ────────────────────────────────────────

/** The sidebar section a page sits below. */
export type ShellParent = { area: "member"; id: MemberNavId };

/**
 * Every member page, by its file under `(prepkit)/`. A sidebar
 * section has no breadcrumbs; a page below one shows a trail that starts at
 * that section. `exempt` pages render no page of their own (a redirect or
 * the not-found view). The route test reads this table and every page file.
 */
export const SHELL_BREADCRUMB_RULES: Record<
  string,
  "section" | "exempt" | ShellParent
> = {
  "member/page.tsx": "section",
  "member/[section]/page.tsx": "section",
  "member/interviews/page.tsx": "section",
  "member/support/page.tsx": "section",
  "member/[section]/[...rest]/page.tsx": "exempt",
  "member/drills/next/page.tsx": "exempt",
  "member/interviews/history/page.tsx": { area: "member", id: "interviews" },
  "member/jobs/page.tsx": { area: "member", id: "interviews" },
  "member/jobs/new/page.tsx": { area: "member", id: "interviews" },
  "member/jobs/[id]/page.tsx": { area: "member", id: "interviews" },
  "member/drills/page.tsx": { area: "member", id: "interviews" },
  "member/drills/[id]/page.tsx": { area: "member", id: "interviews" },
  "member/ai-rounds/[slug]/page.tsx": { area: "member", id: "interviews" },
  "member/support/new/page.tsx": { area: "member", id: "support" },
  "member/support/[publicId]/page.tsx": { area: "member", id: "support" },
};

/** The parent section's path and the catalog key of its sidebar label. */
export function shellParentTarget(parent: ShellParent): {
  path: string;
  labelKey: string;
} {
  const item = MEMBER_NAV.find((entry) => entry.id === parent.id);
  return {
    path: item?.path ?? PREPKIT_PATHS.member,
    labelKey: `member.${parent.id}`,
  };
}
