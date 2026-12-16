import { PublicNotFound } from "@/components/prepkit/shell/locale-not-found";
import { notFoundMetadata } from "@/lib/prepkit/not-found-metadata";

/**
 * Prompt 70 P1-2: carried in the RSC payload of every public page, so a
 * prop-free client leaf (search, the not-found panel and the slim footer).
 */
export default function PrepkitPublicNotFound() {
  return <PublicNotFound />;
}

/** Prompt 70 P3-7: one localized 404 title with the brand suffix. */
export function generateMetadata() {
  return notFoundMetadata();
}
