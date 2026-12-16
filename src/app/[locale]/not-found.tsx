import { LocaleNotFound } from "@/components/prepkit/shell/locale-not-found";
import { notFoundMetadata } from "@/lib/prepkit/not-found-metadata";

/**
 * Prompt 70 P1-2: Next.js carries this boundary in the RSC payload of every
 * page under `[locale]`, so it is a prop-free client leaf rather than a full
 * server-rendered shell. PrepKit groups keep their own not-found pages
 * inside their shells; unmatched URLs use `src/app/global-not-found.tsx`.
 */
export default function NotFound() {
  return <LocaleNotFound />;
}

/** Prompt 70 P3-7: one localized 404 title with the brand suffix. */
export function generateMetadata() {
  return notFoundMetadata();
}
