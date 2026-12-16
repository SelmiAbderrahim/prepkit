"use client";

import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";

import { ShellErrorView } from "@/components/prepkit/shell/boundaries";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";

/**
 * Locale-level error boundary. It uses the PrepKit shell view: a localized explanation, a retry, and a way back to
 * search. It never renders the raw error message; the digest is enough for
 * an operator to find the server log.
 */
export default function LocaleError({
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
    <main
      id="main-content"
      tabIndex={-1}
      className="pk-root flex min-h-screen flex-col outline-none"
    >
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
