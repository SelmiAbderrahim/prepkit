import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { parseLocale } from "@/lib/i18n/config";
import { concealedMetadata } from "@/lib/prepkit/metadata";

type Props = { params: Promise<{ locale: string }> };

/**
 * Prompt 61 P4.5: an unknown nested member URL (`/member/saved/x/y`) would
 * otherwise fall through to the global 404 and lose the member shell. This
 * catch-all sits inside the member layout, so the session guard still runs
 * first and the member not-found page keeps the sidebar.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({
    locale,
    namespace: "prepkit.shell.boundary",
  });
  return concealedMetadata(t("notFoundTitle"));
}

export default async function MemberUnknownPage({ params }: Props) {
  setRequestLocale(parseLocale((await params).locale));
  notFound();
}
