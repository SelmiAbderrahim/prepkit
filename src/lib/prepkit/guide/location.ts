// Where a step happens (prompt 71 P7.2, ported from Pulsy `lib/guide/location.ts`): a PrepKit path without its
// locale prefix plus, at most, the `panel` and `tab` search parameters. No other search parameter is ever read into
// the guide's state, or its storage: a query, a filter or a token never travels through the guide.
// Pure; small enough for the entry bundle.

/** What the guide reads of the current location. */
export interface GuideLocation {
  /** The path without the locale prefix (`/search`, `/member/privacy`). */
  pathname: string;
  panel: string | null;
  tab: string | null;
}

/** The only search parameters a step's route may name. */
export const GUIDE_LOCATION_PARAMS = ["panel", "tab"] as const;
type LocationParam = (typeof GUIDE_LOCATION_PARAMS)[number];

const VALUE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const LOCALE_PREFIX = /^\/(?:en|es|fr|de|ar|ru|zh|ja)(?=\/|$)/;

/** `/en/search` → `/search`; `/ar` → `/`. A path without a locale is kept. */
export function guidePathOf(pathname: string): string {
  const bare = pathname.replace(LOCALE_PREFIX, "");
  return bare === "" ? "/" : bare;
}

/** The guide's location of a browser location: only the path, `panel` and `tab`. */
export function guideLocationOf(
  pathname: string,
  search: { get(name: string): string | null } | null,
): GuideLocation {
  const read = (name: LocationParam) => {
    const value = search?.get(name) ?? null;
    return value && VALUE.test(value) ? value : null;
  };
  return {
    pathname: guidePathOf(pathname),
    panel: read("panel"),
    tab: read("tab"),
  };
}

interface Template {
  path: string[];
  params: Partial<Record<LocationParam, string>>;
  /** A parameter other than `panel`/`tab`, or a malformed one. */
  malformed: boolean;
}

function parseTemplate(template: string): Template {
  const [path = "", query = ""] = template.split("?", 2);
  const params: Partial<Record<LocationParam, string>> = {};
  let malformed = false;
  for (const pair of query ? query.split("&") : []) {
    const [key, value = ""] = pair.split("=", 2);
    if (
      (key === "panel" || key === "tab") &&
      VALUE.test(value) &&
      params[key] === undefined
    )
      params[key] = value;
    else malformed = true;
  }
  return { path: path.split("/").filter(Boolean), params, malformed };
}

function pathMatches(want: readonly string[], pathname: string): boolean {
  const have = pathname.split("/").filter(Boolean);
  for (const [index, part] of want.entries()) {
    if (part === "*") return true;
    const segment = have[index];
    if (segment === undefined) return false;
    if (!part.startsWith(":") && part !== segment) return false;
  }
  return want.length === have.length;
}

/**
 * Whether a route template takes a location: its path matches, and each parameter it names has that value. A template
 * that names no panel matches only while no panel is open; a template that names no tab matches any tab.
 */
export function guideRouteMatches(
  template: string,
  location: GuideLocation,
): boolean {
  const parsed = parseTemplate(template);
  if (parsed.malformed || !pathMatches(parsed.path, location.pathname || "/"))
    return false;
  if ((parsed.params.panel ?? null) !== (location.panel ?? null)) return false;
  return parsed.params.tab === undefined || parsed.params.tab === location.tab;
}

/** Paths a guide never leads to: the API and the auth flow. */
const BLOCKED = /^\/(?:api|sign-in|sign-out|session-expired)(?:\/|$)/;

/** Whether a template is a valid step route: a PrepKit path without its locale, and only `panel`/`tab` parameters. */
export function guideRouteIsValid(template: string): boolean {
  if (!template.startsWith("/") || template.startsWith("//")) return false;
  if (LOCALE_PREFIX.test(template) || BLOCKED.test(template)) return false;
  return !parseTemplate(template).malformed;
}

/** Whether a route template has no parameter to fill, so a link can lead there ("Take me there", "Do it for me"). */
export function guideRouteIsAddress(template: string): boolean {
  return !parseTemplate(template).path.some(
    (part) => part.startsWith(":") || part === "*",
  );
}

/** The address of a location as the guide keeps it: the path, then only `panel` and `tab`. */
export function guideAddressOf(location: GuideLocation): string {
  const query = new URLSearchParams();
  if (location.panel) query.set("panel", location.panel);
  if (location.tab) query.set("tab", location.tab);
  const search = query.toString();
  return search ? `${location.pathname}?${search}` : location.pathname;
}

/** Whether a kept address is one the guide may lead to: a PrepKit path with at most `panel` and `tab`. */
export function guideAddressIsSafe(address: string): boolean {
  if (
    address.length > 300 ||
    !address.startsWith("/") ||
    address.startsWith("//") ||
    /[\s\\#]/.test(address)
  )
    return false;
  const [path = "", query = ""] = address.split("?", 2);
  if (!/^\/(?:[A-Za-z0-9._~%-]+(?:\/[A-Za-z0-9._~%-]+)*)?$/.test(path))
    return false;
  if (LOCALE_PREFIX.test(path) || BLOCKED.test(path)) return false;
  return (
    !query ||
    query.split("&").every((pair) => {
      const [key, value = ""] = pair.split("=", 2);
      return (key === "panel" || key === "tab") && VALUE.test(value);
    })
  );
}
