import {
  BookOpenCheck,
  Github,
  MessageSquareQuote,
  MessagesSquare,
  ShieldCheck,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import type { Locale } from "@/lib/i18n/config";
import type { LandingStats } from "@/server/prepkit/landing";
import type { SourceRepository } from "@/server/prepkit/source-repository";

import { LANDING_CONTAINER } from "./section";

const COLUMNS = [
  "",
  "sm:grid-cols-1",
  "sm:grid-cols-2",
  "sm:grid-cols-3",
  "sm:grid-cols-4",
];

/**
 * Proof strip: up to four live counts (approved listings, approved
 * questions, checked company policies, then GitHub stars or practice
 * sessions). Each item is left out at zero and the strip disappears when
 * nothing is left. No logos, no audience claims, no rounded-up numbers.
 */
export async function TrustStrip({
  locale,
  stats,
  listings,
  repository,
}: {
  locale: Locale;
  stats: LandingStats | null;
  listings: number;
  repository: SourceRepository | null;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const number = new Intl.NumberFormat(locale);
  const candidates: { id: string; icon: ReactNode; count: number }[] = [
    { id: "listings", icon: <BookOpenCheck />, count: listings },
    {
      id: "questions",
      icon: <MessageSquareQuote />,
      count: stats?.questions ?? 0,
    },
    {
      id: "policies",
      icon: <ShieldCheck />,
      count: stats?.checkedPolicies ?? 0,
    },
    { id: "stars", icon: <Github />, count: repository?.stars ?? 0 },
    {
      id: "sessions",
      icon: <MessagesSquare />,
      count: stats?.practiceSessions ?? 0,
    },
  ];
  const items = candidates.filter((item) => item.count > 0).slice(0, 4);
  if (items.length === 0) return null;

  return (
    <section
      aria-label={t("trust.label")}
      className="border-y border-pk-line bg-pk-surface/40"
      data-trust-strip
    >
      <ul
        className={`${LANDING_CONTAINER} grid grid-cols-2 ${COLUMNS[items.length]}`}
      >
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-col items-center gap-1 px-2 py-8 text-center lg:py-10"
            data-trust-item={item.id}
          >
            <span
              dir="ltr"
              className="pk-display font-[Georgia,'Times_New_Roman',serif] text-4xl tabular-nums text-pk-ink lg:text-5xl"
            >
              {number.format(item.count)}
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm text-pk-ink-muted [&_svg]:size-4 [&_svg]:text-pk-accent-text">
              <span aria-hidden>{item.icon}</span>
              {t(`trust.${item.id}`, { count: item.count })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
