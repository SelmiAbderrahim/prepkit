import type { ReactNode } from "react";

import PrepkitPublicLayout from "../(public)/layout";

/**
 * Short marketing pages (/faq) share the public shell without the
 * `(public)` group's `loading.tsx`, for the same reason as the landing
 * page: a streamed shell would push the localized metadata out of <head>.
 */
export default async function PagesLayout(props: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  return <PrepkitPublicLayout {...props} />;
}
