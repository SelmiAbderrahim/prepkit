import "server-only";

import { directoryPath } from "@/lib/prepkit/directory-pages";
import { directoryIndex } from "@/server/prepkit/directory-pages";

/**
 * Prompt 61 P4.3: approved companies are saveable from the AI-policy index,
 * but only some have a published company page. Returns the company slugs
 * that do, or `null` when the directory cannot be read (links then keep
 * their default company-page form).
 */
export async function companyPageSlugs(): Promise<ReadonlySet<string> | null> {
  try {
    return new Set(
      (await directoryIndex()).flatMap((page) =>
        page.family === "company" && page.company ? [page.company.slug] : [],
      ),
    );
  } catch {
    return null;
  }
}

/**
 * Locale-less public path of each roadmap embedded by a role page, keyed by
 * roadmap slug. `/roadmaps/<roadmap slug>` redirects to that page, and a
 * client-side redirect drops the `#roadmap-progress` fragment, so deep links
 * go straight to the page. `null` when the directory cannot be read.
 */
export async function roadmapPagePaths(): Promise<ReadonlyMap<
  string,
  string
> | null> {
  try {
    return new Map(
      (await directoryIndex()).flatMap((page) =>
        page.family === "role" && page.roadmap
          ? [[page.roadmap.slug, directoryPath("role", page.slug)] as const]
          : [],
      ),
    );
  } catch {
    return null;
  }
}
