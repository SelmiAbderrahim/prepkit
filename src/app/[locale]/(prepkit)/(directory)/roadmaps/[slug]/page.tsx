import { directoryMemberSlots } from "@/components/prepkit/detail/directory-members";
import {
  DirectoryPage,
  type DirectoryProps,
  directoryMetadata,
} from "@/components/prepkit/directory-page";
import {
  RoadmapFallback,
  roadmapFallbackMetadata,
} from "@/components/prepkit/roadmap-detail";

export const revalidate = 60;
// No `generateStaticParams` here or on the other DB-backed families: the
// production image builds against an empty database, so the list came out
// empty and every slug fell back to an on-demand ISR render, which then threw
// DYNAMIC_SERVER_USAGE on the root layout's nonce `headers()` read (HTTP 500).
// Without static params the route renders per request, like listings.
/**
 * The role directory page owns `/roadmaps/<slug>`. Prompt 61: when no
 * qualified role page has the slug, the same route serves the approved
 * roadmap aggregate instead of a 404, so every approved roadmap has a URL.
 */
export function generateMetadata(props: DirectoryProps) {
  return directoryMetadata("role", props, roadmapFallbackMetadata);
}
export default function Page(props: DirectoryProps) {
  return (
    <DirectoryPage
      {...props}
      family="role"
      members={directoryMemberSlots}
      fallback={RoadmapFallback}
    />
  );
}
