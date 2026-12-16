import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import type { ReactNode } from "react";
import { MemberOnly } from "../shell/client-leaves";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { startFreeHref } from "@/lib/prepkit/landing";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";

import { pkButtonVariants } from "../button";
import { LANDING_CONTAINER } from "./section";

/** Full-width closing band: one line, one action, the friction reducer. */
export async function FinalCta({
  locale,
  providers,
}: {
  locale: Locale;
  /** Prompt 70 P1-2: unused; the HTML is the same for every visitor. */
  signedIn?: unknown;
  /** Social sign-in links, when any provider is configured. */
  providers?: ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  return (
    <section
      aria-labelledby="pk-landing-final-heading"
      className="relative overflow-hidden border-t border-pk-line"
      id="pk-landing-final"
    >
      <div aria-hidden className="pk-grid-bg absolute inset-0 -z-10" />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[radial-gradient(50%_70%_at_50%_100%,hsl(var(--pk-glow)/0.22),transparent_70%)]"
      />
      <div
        className={`${LANDING_CONTAINER} flex flex-col items-center py-20 text-center lg:py-28`}
      >
        <h2
          id="pk-landing-final-heading"
          className="pk-display max-w-3xl text-pk-h2-sm text-pk-ink lg:text-[4.5rem] lg:leading-none"
        >
          {t("finalCta.title")}
        </h2>
        <div className="mt-9 flex flex-col items-center gap-3 sm:flex-row">
          <MemberOnly
            fallback={
              <>
                <Link
                  prefetch={false}
                  href={startFreeHref(locale, false)}
                  className={`${pkButtonVariants({ variant: "primary", size: "xl" })} pk-lift`}
                >
                  {t("finalCta.primary")}
                  <ArrowRight aria-hidden className="rtl:rotate-180" />
                </Link>
                {providers}
              </>
            }
          >
            <Link
              prefetch={false}
              href={prefixLocale(`${PREPKIT_PATHS.member}/interviews`, locale)}
              className={`${pkButtonVariants({ variant: "primary", size: "xl" })} pk-lift`}
            >
              {t("hero.primaryMember")}
              <ArrowRight aria-hidden className="rtl:rotate-180" />
            </Link>
          </MemberOnly>
        </div>
      </div>
    </section>
  );
}
