import { guardDetailRequest } from "@/server/prepkit/detail-pages";
import { guardDirectoryRequest } from "@/server/prepkit/directory-pages";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { GuideResume } from "@/components/prepkit/guide/guide-resume";
import { RouteProgress } from "@/components/prepkit/route-progress";
import { PublicFooter } from "@/components/prepkit/shell/public-footer";
import { PublicHeader } from "@/components/prepkit/shell/public-header";
import { SkipToContent } from "@/components/prepkit/shell/skip-to-content";
import { type Locale, parseLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import {
  isLocaleRoot,
  isSearchPath,
  isSignInPath,
} from "@/lib/prepkit/navigation";
import { currentRequestPath } from "@/server/prepkit/shell-viewer";

/**
 * PrepKit public shell (prompt 29): search-first header, category
 * navigation, and footer. Pages render their own `<main id="main-content">`.
 */
export default async function PrepkitPublicLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale: Locale = parseLocale(raw);
  setRequestLocale(locale);
  const requestPath = await currentRequestPath();
  await guardDirectoryRequest(requestPath);
  await guardDetailRequest(requestPath);
  const isHome = requestPath ? isLocaleRoot(requestPath) : false;
  // The search page renders its own, query-bound search form; a second,
  // empty header field there would contradict it.
  const isSearch = requestPath ? isSearchPath(requestPath) : false;
  // Sign-in keeps the top bar but drops the category row: one task, less noise.
  const isSignIn = requestPath ? isSignInPath(requestPath) : false;
  // Prompt 70 P1-2: nothing here reads the viewer, so a public page's HTML
  // is the same for every visitor. Per-viewer controls are client islands.
  const t = await getTranslations({ locale, namespace: "prepkit.shell" });

  return (
    <div className="group/shell pk-root flex min-h-screen flex-col">
      <SkipToContent label={t("skipToContent")} />
      <RouteProgress label={t("boundary.loading")} />
      <PublicHeader
        locale={locale}
        showSearch={!isSearch}
        showCategories={!isSignIn}
      />
      <div className="flex flex-1 flex-col">{children}</div>
      {/* A not-found page brings its own slim footer (prompt 61 P4.5). */}
      <div className="contents group-has-[[data-pk-not-found]]/shell:hidden">
        <PublicFooter locale={locale} newsletter={isHome} />
      </div>
      {/* Prompt 71 P7.4: a member's running guide continues on public pages. */}
      <GuideResume
        locale={locale}
        features={{ targetedPrep: isFeatureOn("targetedPrep") }}
      />
    </div>
  );
}
