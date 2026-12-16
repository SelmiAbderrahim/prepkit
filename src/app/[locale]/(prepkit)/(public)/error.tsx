"use client";

import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";

import { ShellErrorView } from "@/components/prepkit/shell/boundaries";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";

export default function PrepkitPublicError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("prepkit.shell.boundary");
  const params = useParams<{ locale?: string }>();
  const locale = parseLocale(params?.locale);
  return (
    <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
      <ShellErrorView
        shell="public"
        digest={error.digest}
        reset={reset}
        homeHref={prefixLocale(PREPKIT_PATHS.search, locale)}
        homeLabel={t("publicHome")}
      />
    </main>
  );
}
