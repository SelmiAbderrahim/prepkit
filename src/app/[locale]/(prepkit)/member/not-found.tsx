import { notFoundMetadata } from "@/lib/prepkit/not-found-metadata";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";

/**
 * Rendered inside the member shell, so the sidebar stays. Prompt 61 P4.5:
 * three ways forward, Overview, Search and Practice.
 */
export default async function MemberNotFound() {
  const locale = parseLocale(await getLocale());
  const [t, nav] = await Promise.all([
    getTranslations({ locale, namespace: "prepkit.shell.boundary" }),
    getTranslations({ locale, namespace: "prepkit.shell" }),
  ]);
  return (
    <StatePanel
      kind="notFound"
      headingLevel={1}
      title={t("notFoundTitle")}
      body={t("notFoundBody")}
      primaryAction={
        <Link
          href={prefixLocale(PREPKIT_PATHS.member, locale)}
          className={pkButtonVariants()}
        >
          {nav("member.dashboard")}
        </Link>
      }
      secondaryAction={
        <>
          <Link
            href={prefixLocale(PREPKIT_PATHS.search, locale)}
            className={pkButtonVariants({ variant: "secondary" })}
          >
            {nav("nav.search")}
          </Link>
          <Link
            href={prefixLocale(`${PREPKIT_PATHS.member}/interviews`, locale)}
            className={pkButtonVariants({ variant: "secondary" })}
          >
            {nav("nav.practice")}
          </Link>
        </>
      }
    />
  );
}

/** Prompt 70 P3-7: one localized 404 title with the brand suffix. */
export function generateMetadata() {
  return notFoundMetadata();
}
