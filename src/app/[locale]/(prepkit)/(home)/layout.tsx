import type { ReactNode } from "react";

import PrepkitPublicLayout from "../(public)/layout";

/**
 * The landing page shares the public shell but sits outside the `(public)`
 * group on purpose: that group's `loading.tsx` wraps its pages in a Suspense
 * boundary, which lets the shell flush before the localized metadata
 * resolves and pushes every metadata tag out of `<head>`. Without the
 * boundary the document waits for the cached landing reads, and the
 * metadata is in the head for every client, not only for HTML-limited bots.
 */
export default async function LandingLayout(props: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  return <PrepkitPublicLayout {...props} />;
}
