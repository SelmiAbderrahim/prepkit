"use client";

import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";

import { ShellErrorView } from "@/components/prepkit/shell/boundaries";
import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";

export default function MemberError({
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
    <ShellErrorView
      shell="member"
      digest={error.digest}
      reset={reset}
      homeHref={prefixLocale(PREPKIT_PATHS.member, locale)}
      homeLabel={t("memberHome")}
    />
  );
}
