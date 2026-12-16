import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { socialSignInConfig } from "@/components/prepkit/account/social-sign-in";
import { BentoSection } from "@/components/prepkit/landing/bento";
import { ExploreGuides } from "@/components/prepkit/landing/explore-guides";
import { FaqSection, landingTopFaqs } from "@/components/prepkit/landing/faq";
import { FinalCta } from "@/components/prepkit/landing/final-cta";
import { FounderSection } from "@/components/prepkit/landing/founder";
import { LandingHero } from "@/components/prepkit/landing/hero";
import { HowItWorks } from "@/components/prepkit/landing/how-it-works";
import { MobileCtaBar } from "@/components/prepkit/landing/mobile-cta-bar";
import { TrustStrip } from "@/components/prepkit/landing/trust-strip";
import { TryIt } from "@/components/prepkit/landing/try-it";
import { MemberOnly } from "@/components/prepkit/shell/client-leaves";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { brandLogoSrc } from "@/lib/prepkit/brand-assets";
import { searchActionTarget, startFreeHref } from "@/lib/prepkit/landing";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_BRAND_NAME } from "@/lib/prepkit/shell";
import {
  faqJsonLd,
  itemListJsonLd,
  organizationJsonLd,
  softwareApplicationJsonLd,
  websiteJsonLd,
} from "@/lib/seo/jsonld";
import { siteConfig } from "@/lib/seo/site";
import { enabledSocialProviders } from "@/server/auth/social-providers";
import {
  type LandingDirectorySnapshot,
  type LandingStats,
  landingCompanyPolicies,
  landingDirectorySnapshot,
  landingStats,
  publishedGuideHubs,
} from "@/server/prepkit/landing";
import { sourceRepository } from "@/server/prepkit/source-repository";

/**
 * PrepKit home. One goal: sign in. A Server Component from top to bottom;
 * client leaves are the tabs, the try-a-question form, sign-in dialogs, the
 * FAQ accordion and the persistent calls to action. Every data-driven block
 * (trust strip, directory, policy tracker) reads real aggregates through
 * the landing cache and hides itself when empty, so the page never shows an
 * empty state or an invented number. Sections render inline rather than
 * behind Suspense, and the route group has no `loading.tsx` (see
 * `layout.tsx`): a streamed shell would push the metadata out of `<head>`.
 */
type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.landing" });
  // Self canonical, eight hreflang entries plus x-default, indexable, and the
  // landing card at `/{locale}/og`; the helper keeps the host on `siteConfig`.
  return prepkitMetadata({
    locale,
    path: "/",
    title: t("meta.title"),
    description: t("meta.description"),
    visibility: "public",
    ogPath: "/og",
    ogAlt: t("meta.ogAlt"),
  });
}

async function settle<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

export default async function LandingPage({ params }: Props) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const [t, faqs, snapshot, stats, repository, policies, guides] =
    await Promise.all([
      getTranslations({ locale, namespace: "prepkit.landing" }),
      landingTopFaqs(locale),
      settle(() => landingDirectorySnapshot(6)),
      settle<LandingStats>(() => landingStats()),
      settle(() => sourceRepository()),
      settle(() => landingCompanyPolicies(50)),
      settle(() => publishedGuideHubs()),
    ]);
  // Prompt 70 P1-2: the landing HTML is the same for every visitor; the
  // member's actions are client islands decided by the session.
  const providers = enabledSocialProviders();
  const directory: LandingDirectorySnapshot = snapshot ?? {
    items: [],
    facets: [],
    total: 0,
  };
  const logo = brandLogoSrc();
  const social = await socialSignInConfig(locale, providers);

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="pk-landing pk-grain w-full flex-1 outline-none"
    >
      <JsonLd
        data={organizationJsonLd({
          name: PREPKIT_BRAND_NAME,
          description: t("hero.answer"),
          ...(logo ? { logoPath: logo as `/${string}` } : {}),
          ...(repository ? { sameAs: [repository.url] } : {}),
        })}
      />
      <JsonLd
        data={websiteJsonLd({
          name: PREPKIT_BRAND_NAME,
          description: t("meta.description"),
          searchTarget: searchActionTarget(siteConfig.url, locale),
        })}
      />
      <JsonLd
        data={softwareApplicationJsonLd({
          name: PREPKIT_BRAND_NAME,
          description: t("meta.description"),
          path: prefixLocale("/", locale),
        })}
      />
      <JsonLd
        data={faqJsonLd(
          faqs.map((faq) => ({ question: faq.question, answer: faq.answer })),
        )}
      />
      {directory.items.length > 0 ? (
        <JsonLd
          data={itemListJsonLd(
            directory.items.slice(0, 3).map((item) => ({
              name: item.title,
              url: prefixLocale(`/listings/${item.slug}`, locale),
            })),
          )}
        />
      ) : null}

      {
        await LandingHero({
          locale,
          providers,
        })
      }
      {
        await TrustStrip({
          locale,
          stats,
          listings: directory.total,
          repository,
        })
      }
      {await HowItWorks({ locale })}
      {await TryIt({ locale, social })}
      {
        await BentoSection({
          locale,
          listings: directory.items,
          total: directory.total,
          policies: policies ?? [],
          repository,
        })
      }
      {/* Below the fold: links only to guide hubs with published pages. */}
      {await ExploreGuides({ locale, hubs: guides ?? [] })}
      {await FounderSection({ locale })}
      {await FaqSection({ locale, faqs })}
      {await FinalCta({ locale })}

      <MemberOnly
        fallback={
          <MobileCtaBar
            href={startFreeHref(locale, false)}
            label={t("sticky.cta")}
            regionLabel={t("sticky.label")}
            dismissLabel={t("sticky.dismiss")}
          />
        }
      >
        {null}
      </MemberOnly>
    </main>
  );
}
