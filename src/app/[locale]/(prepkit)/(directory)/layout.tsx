import type { ReactNode } from "react";

import PrepkitPublicLayout from "../(public)/layout";

/** Native body text keeps long resource lists inexpensive to lay out. The
 * next/font face remains on editorial headings; all text is server-rendered. */
export default async function DirectoryLayout(props: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  return (
    <div className="[&_.pk-root]:[font-family:system-ui,sans-serif] [&_h1]:font-sans [&_h2]:font-sans">
      <PrepkitPublicLayout {...props} />
    </div>
  );
}
