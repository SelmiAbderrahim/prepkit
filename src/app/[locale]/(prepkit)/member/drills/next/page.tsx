import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";

import { parseLocale, prefixLocale } from "@/lib/i18n/config";
import { isFeatureOn } from "@/lib/prepkit/features";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { db } from "@/server/db/client";
import { drillOverview } from "@/server/prepkit/drills";
import { getShellViewer } from "@/server/prepkit/shell-viewer";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.drills" });
  return prepkitMetadata({
    locale,
    path: "/member/drills/next",
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility: "private",
  });
}

/**
 * Prompt 67 M.5: the email's "first drill" link. One fixed path for every
 * recipient of a skill (no identifier in the email); it opens the member's
 * open drill for that skill, else the next drill, else the drill list.
 */
export default async function NextDrillPage({ params, searchParams }: Props) {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  if (!isFeatureOn("weaknessLoop")) notFound();
  const viewer = await getShellViewer();
  if (viewer.status !== "member") return null;
  const overview = await drillOverview(db, viewer.userId);
  // `skill` names a rubric dimension, the same for every recipient.
  const raw = (await searchParams).skill;
  const skill =
    typeof raw === "string" && /^[a-z_]{1,40}$/.test(raw) ? raw : null;
  const open = overview.all.filter((item) => item.state === "open");
  const next =
    (skill ? open.find((item) => item.dimension === skill)?.id : undefined) ??
    overview.queue[0]?.id ??
    open[0]?.id ??
    null;
  redirect(
    prefixLocale(next ? `/member/drills/${next}` : "/member/drills", locale),
  );
}
