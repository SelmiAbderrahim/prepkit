"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { memberApi } from "@/lib/prepkit/member-client";

type Foot = { ready: number; firstDrillId: string | null };
export type FootDimension = {
  name: string;
  status: string;
  score: number | null;
};

/** The lowest assessed score of this report; the first one wins a tie. */
export function weakestDimension(dimensions: readonly FootDimension[]) {
  let weakest: FootDimension | null = null;
  for (const item of dimensions)
    if (
      item.status === "assessed" &&
      item.score !== null &&
      (!weakest || item.score < (weakest.score ?? Number.POSITIVE_INFINITY))
    )
      weakest = item;
  return weakest?.name ?? null;
}

/**
 * Prompt 67 M.1 (3): the foot of every report. "Your weakest area is X. N
 * drills are ready." with this report's lowest assessed skill and the
 * member's real open drill count.
 */
export function ReportFoot({
  locale,
  dimensions,
}: {
  locale: Locale;
  dimensions: readonly FootDimension[];
}) {
  const t = useTranslations("prepkit.reportFoot");
  const [foot, setFoot] = useState<Foot | null>(null);
  useEffect(() => {
    let live = true;
    memberApi()
      .drills.reportFoot.query()
      .then((value) => {
        if (live) setFoot(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const weakest = weakestDimension(dimensions);
  if (!foot || (!weakest && foot.ready === 0)) return null;
  return (
    <section
      aria-label={t("label")}
      className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-sunken p-4"
      data-report-foot
    >
      <p>
        {weakest ? <>{t("weakest", { dimension: weakest })} </> : null}
        {t("ready", { count: foot.ready })}
      </p>
      {foot.ready > 0 ? (
        <Link
          href={prefixLocale(
            foot.firstDrillId
              ? `/member/drills/${foot.firstDrillId}`
              : "/member/drills",
            locale,
          )}
          className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
        >
          {t("open")}
        </Link>
      ) : null}
    </section>
  );
}
