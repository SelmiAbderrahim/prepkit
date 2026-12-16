import { ArrowRight, ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { LANDING_FOUNDER } from "@/lib/prepkit/founder";
import { legalPath } from "@/lib/prepkit/legal";

import { LANDING_CONTAINER } from "./section";

/**
 * Who builds PrepKit: a short first-person quote, the builder's photo and
 * name, public profiles, and a link to the about page. The identity comes
 * from `LANDING_FOUNDER` (owner-directed, from a public profile) and the
 * quote from one catalog key per locale; it states only verifiable facts.
 */
export async function FounderSection({ locale }: { locale: Locale }) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.landing.founder",
  });
  const about = await getTranslations({
    locale,
    namespace: "prepkit.legal.pages.about",
  });
  return (
    <section
      id="pk-landing-founder"
      aria-labelledby="pk-landing-founder-heading"
      className="pk-section"
    >
      <figure
        className={`${LANDING_CONTAINER} flex max-w-3xl flex-col items-center text-center`}
      >
        <h2 id="pk-landing-founder-heading" className="sr-only">
          {t("title")}
        </h2>
        <blockquote className="pk-display font-[Georgia,'Times_New_Roman',serif] text-2xl leading-snug text-pk-ink sm:text-3xl">
          {t.rich("story", {
            ltr: (chunks) => (
              <bdi dir="ltr" className="whitespace-nowrap">
                {chunks}
              </bdi>
            ),
          })}
        </blockquote>
        <figcaption className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
          <Image
            src={LANDING_FOUNDER.photo}
            alt=""
            width={44}
            height={44}
            className="size-11 rounded-full object-cover"
          />
          <span className="text-start">
            <span className="block font-medium text-pk-ink">
              <bdi>{LANDING_FOUNDER.name}</bdi>
            </span>
            <span className="block text-pk-ink-muted">{t("role")}</span>
          </span>
          <ul className="flex items-center gap-1">
            {LANDING_FOUNDER.profiles.map((profile) => (
              <li key={profile.href}>
                <a
                  href={profile.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-pk px-2 text-pk-ink-muted underline-offset-4 hover:text-pk-ink hover:underline"
                >
                  <span dir="ltr">{profile.label}</span>
                  <ExternalLink aria-hidden className="size-3.5" />
                  <span className="sr-only"> {t("newTab")}</span>
                </a>
              </li>
            ))}
          </ul>
          <Link
            prefetch={false}
            href={prefixLocale(legalPath("about"), locale)}
            className="inline-flex min-h-11 items-center gap-1 text-pk-accent-text underline-offset-4 hover:underline"
          >
            {about("title")}
            <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
          </Link>
        </figcaption>
      </figure>
    </section>
  );
}
