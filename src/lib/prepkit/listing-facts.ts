import { METADATA_ONLY_EDITORIAL_SOURCES } from "./listing-editorial";
import { SOURCE_REPOSITORY_REGISTRY } from "./registries";

/**
 * Prompt 62 P1-28: who published a listed work.
 *
 * A recorded `publisher` always wins. Otherwise the attribution party is the
 * publisher only when the licensed source *is* the listed work (a handbook
 * page, a course lesson, a primer exercise). Collection sources list other
 * people's work, so their attribution party is a list curator, never the
 * publisher; for those, and for anything unregistered or link-only, the fact
 * stays empty and the page leaves the row out rather than inventing one.
 * The collection set mirrors the "list metadata only" / "linked material
 * is a separate work" scopes in the source registry notes.
 */
export const COLLECTION_SOURCES = new Set<string>([
  ...METADATA_ONLY_EDITORIAL_SOURCES,
  "awesome-ios",
  "awesome-android-ui",
  "ossu-computer-science",
  "book-of-secret-knowledge",
  "coding-interview-university",
  "data-engineering-roadmap",
  "olshansk-interview",
  "neetcode-150-blind-75",
]);

const GITHUB_REPO = /^https:\/\/github\.com\/([^/]+\/[^/#?]+)/i;

export function listingPublisher(listing: {
  publisher?: string | null;
  url: string;
  sourceRepo: string | null;
  attribution: { party?: string | null };
}): string | null {
  const recorded = listing.publisher?.trim();
  if (recorded) return recorded;
  const party = listing.attribution.party?.trim();
  if (!party || !listing.sourceRepo) return null;
  if (COLLECTION_SOURCES.has(listing.sourceRepo)) return null;
  const source = SOURCE_REPOSITORY_REGISTRY.find(
    (entry) => entry.id === listing.sourceRepo,
  );
  if (
    !source ||
    (source.classification !== "EMBED_WITH_ATTRIBUTION" &&
      source.classification !== "SHARE_ALIKE_SECTION")
  )
    return null;
  // A GitHub link into a different repository is someone else's work.
  const linked = GITHUB_REPO.exec(listing.url)?.[1]?.toLowerCase();
  const own = GITHUB_REPO.exec(source.repositoryUrl)?.[1]?.toLowerCase();
  if (linked && own && linked !== own) return null;
  return party;
}
