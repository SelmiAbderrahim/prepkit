import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { MemberOnly } from "../shell/client-leaves";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { startFreeHref } from "@/lib/prepkit/landing";
import { PREPKIT_PATHS } from "@/lib/prepkit/shell";
import type { SocialProvider } from "@/lib/prepkit/social-providers";
import { cn } from "@/lib/utils";

import { pkButtonVariants } from "../button";
import { SampleReport } from "./sample-report";
import { LANDING_CONTAINER } from "./section";

const PROVIDER_NAMES: Record<SocialProvider, string> = {
  github: "GitHub",
  google: "Google",
};

/**
 * One claim, one line of support, two actions, and the product itself: a
 * sample report that replays how evidence is quoted and scored. The trust
 * line names the real sign-in methods. The sticky header CTA watches
 * #pk-hero-cta. P1-3: a signed-in member sees "Continue practicing" (to
 * practice) and no sign-up reassurance; the server knows the session.
 */
export async function LandingHero({
  locale,
  providers,
}: {
  locale: Locale;
  /** Prompt 70 P1-2: unused; the HTML is the same for every visitor. */
  signedIn?: unknown;
  providers: readonly SocialProvider[];
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  const methods = [
    ...providers.map((provider) => PROVIDER_NAMES[provider]),
    t("hero.email"),
  ];

  return (
    <section
      aria-labelledby="pk-landing-headline"
      className="relative overflow-hidden"
    >
      <div aria-hidden className="pk-grid-bg absolute inset-0 -z-10" />
      <div
        className={`${LANDING_CONTAINER} grid items-center gap-12 pb-18 pt-12 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-12 lg:gap-10 lg:py-16`}
      >
        <div className="min-w-0 lg:col-span-7">
          <h1
            id="pk-landing-headline"
            className="pk-display text-[3rem] text-pk-ink sm:text-pk-hero"
          >
            {t("hero.headline")}
          </h1>
          <p
            className="mt-6 max-w-[32rem] text-pretty text-pk-lead text-pk-ink-muted"
            data-landing-answer
          >
            {t("hero.answer")}
          </p>
          <div
            id="pk-hero-cta"
            className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center"
          >
            {/* Prompt 70 P1-2: visitors' action in the HTML; a member's
                session swaps in theirs after hydration. */}
            <MemberOnly
              fallback={
                <Link
                  prefetch={false}
                  href={startFreeHref(locale, false)}
                  className={cn(
                    pkButtonVariants({ variant: "primary", size: "xl" }),
                    "pk-lift group",
                  )}
                >
                  {t("hero.primary")}
                  <ArrowRight
                    aria-hidden
                    className="transition-transform duration-200 ease-pk-out group-hover:translate-x-0.5 motion-reduce:transition-none rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </Link>
              }
            >
              <Link
                prefetch={false}
                href={prefixLocale(
                  `${PREPKIT_PATHS.member}/interviews`,
                  locale,
                )}
                className={cn(
                  pkButtonVariants({ variant: "primary", size: "xl" }),
                  "pk-lift group",
                )}
              >
                {t("hero.primaryMember")}
                <ArrowRight
                  aria-hidden
                  className="transition-transform duration-200 ease-pk-out group-hover:translate-x-0.5 motion-reduce:transition-none rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </Link>
            </MemberOnly>
            <a
              href="#pk-landing-try"
              className={cn(
                pkButtonVariants({ variant: "outline", size: "xl" }),
                "pk-lift",
              )}
            >
              {t("hero.secondary")}
            </a>
          </div>
          {/* P1-3: sign-up reassurance is for visitors; a member already
              has an account, so the line is not rendered for them. */}
          <MemberOnly
            fallback={
              <ul
                aria-label={t("hero.trustLabel")}
                className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-pk-ink-muted"
              >
                {[t("hero.free"), methods.join(" / ")].map((item, index) => (
                  <li key={item} className="flex items-center gap-2">
                    {index > 0 ? (
                      <span aria-hidden className="text-pk-ink-faint">
                        ·
                      </span>
                    ) : null}
                    {item}
                  </li>
                ))}
              </ul>
            }
          >
            {null}
          </MemberOnly>
        </div>
        <div className="relative min-w-0 lg:col-span-5">
          <div
            aria-hidden
            className="pk-hero-glow pointer-events-none absolute -inset-16 -z-10"
          />
          {await SampleReport({ locale })}
        </div>
      </div>
    </section>
  );
}
