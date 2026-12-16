import { getTranslations } from "next-intl/server";

import {
  Breadcrumb,
  type BreadcrumbItem,
} from "@/components/prepkit/breadcrumb";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { type ShellParent, shellParentTarget } from "@/lib/prepkit/shell";

/**
 * Prompt 70 P2-9: the trail for a page below a sidebar section. It starts at
 * that section (`SHELL_BREADCRUMB_RULES`), may pass through intermediate
 * pages, and ends at the current page. Top-level sections render none.
 */
export async function SectionBreadcrumb({
  locale,
  parent,
  via = [],
  current,
  currentLang,
}: {
  locale: Locale;
  parent: ShellParent;
  via?: BreadcrumbItem[];
  current: string;
  /** Source-language titles (a subject line, a company name) keep their own. */
  currentLang?: string;
}) {
  const shell = await getTranslations({ locale, namespace: "prepkit.shell" });
  const crumb = await getTranslations({
    locale,
    namespace: "prepkit.ui.breadcrumb",
  });
  const target = shellParentTarget(parent);
  return (
    <Breadcrumb
      label={crumb("label")}
      items={[
        {
          name: shell(target.labelKey),
          url: prefixLocale(target.path, locale),
        },
        ...via,
        { name: current, url: "", lang: currentLang },
      ]}
    />
  );
}

/** Intermediate step names for job and drill pages. */
export async function jobsTitle(locale: Locale): Promise<string> {
  const t = await getTranslations({ locale, namespace: "prepkit.jobs.list" });
  return t("title");
}

export async function drillsTitle(locale: Locale): Promise<string> {
  const t = await getTranslations({ locale, namespace: "prepkit.drills" });
  return t("title");
}
