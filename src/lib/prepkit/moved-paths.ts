/**
 * Locale-prefixed pages that moved permanently. The middleware answers these
 * with a 301 before anything renders. Kept free of server imports because the
 * edge middleware bundles it.
 */
const MOVED_PATHS: Readonly<Record<string, string>> = {
  "/login": "/sign-in",
};

const LOCALE_PREFIX = /^\/(en|es|fr|de|ar|ru|zh|ja)(\/.+)$/;

/** The new path, or `null`. A trailing slash is ignored. */
export function movedPath(pathname: string): string | null {
  const parsed = LOCALE_PREFIX.exec(pathname);
  if (!parsed) return null;
  const target = MOVED_PATHS[(parsed[2] as string).replace(/\/+$/, "")];
  return target ? `/${parsed[1]}${target}` : null;
}
