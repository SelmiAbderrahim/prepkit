import { MessageSquareText } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";

import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { roadmapPath } from "@/lib/prepkit/directory-search";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import { LICENSE_REGISTRY } from "@/lib/prepkit/registries";
import { roadmapSteps } from "@/lib/prepkit/roadmap-steps";
import {
  allSourcesFreeAndOpen,
  pathChipValues,
  starterSteps,
  totalEffortHours,
} from "@/lib/prepkit/roadmap-timeline";
import { breadcrumbJsonLd, guideJsonLd } from "@/lib/seo/jsonld";
import { readRoadmapPage } from "@/server/prepkit/roadmap-pages";

import { pkButtonVariants } from "./button";
import { roadmapSummary } from "./derived-roadmap";
import { PracticeLink } from "./detail/detail-parts";
import { MemberActionsBoundary } from "./detail/member-boundary";
import { RoadmapChecklist } from "./detail/roadmap-checklist";
import { SourceLanguageNotice } from "./notices";
import {
  RoadmapAbout,
  RoadmapHero,
  RoadmapLegalRow,
  RoadmapSourceSection,
  hasSourceSection,
  roadmapResources,
} from "./roadmap-guided";
import { pkTextLinkClass } from "./shell/page-header";

const META_DESCRIPTION_MAX = 300;

function metaDescription(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= META_DESCRIPTION_MAX) return text;
  const cut = text.slice(0, META_DESCRIPTION_MAX - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1))}…`;
}

async function read(locale: Locale, slug: string) {
  const page = await readRoadmapPage(slug);
  if (!page) notFound();
  // One roadmap, one URL: a roadmap a role page embeds lives there.
  if (page.kind === "redirect")
    permanentRedirect(prefixLocale(page.path, locale));
  return page;
}

/**
 * Metadata for an approved roadmap that no qualified role page embeds
 * (prompt 61 P1.4). Thin roadmaps stay reachable but `noindex, follow`.
 */
export async function roadmapFallbackMetadata({
  locale,
  slug,
}: {
  locale: Locale;
  slug: string;
}): Promise<Metadata> {
  setRequestLocale(locale);
  const page = await read(locale, slug);
  const path = roadmapPath(page.roadmap.slug);
  return prepkitMetadata({
    locale,
    path,
    title: page.roadmap.title,
    description: metaDescription(page.roadmap.description),
    visibility: page.indexable ? "public" : "utility",
    ogPath: `${path}/og`,
    ogAlt: page.roadmap.title,
  });
}

/**
 * The roadmap aggregate on its own URL (prompt 61), as the prompt 66 guided
 * timeline: hero with computed chips, Start/Continue, Save and Practice;
 * sidebar progress and step list; the numbered path; the source and license
 * section (never collapsed, share-alike notice once); key facts; the legal
 * row last. Attribution and licensed content are never gated.
 */
export async function RoadmapFallback({
  locale,
  slug,
}: {
  locale: Locale;
  slug: string;
}) {
  setRequestLocale(locale);
  const page = await read(locale, slug);
  const { roadmap } = page;
  const t = await getTranslations({ locale, namespace: "prepkit.roadmaps" });
  const facts = await getTranslations({ locale, namespace: "prepkit" });
  const attribution = await getTranslations({
    locale,
    namespace: "prepkit.attribution",
  });
  const path = prefixLocale(roadmapPath(roadmap.slug), locale);
  const indexPath = prefixLocale(PREPKIT_PATHS.roadmaps, locale);
  const crumbs = [
    { name: "PrepKit", url: prefixLocale("/", locale) },
    { name: t("heading"), url: indexPath },
    { name: roadmap.title, url: path },
  ];
  const derived = roadmap.origin === "derived";
  const summary = await roadmapSummary(locale, roadmap.description);
  const license = roadmap.license
    ? (LICENSE_REGISTRY.find((entry) => entry.id === roadmap.license)
        ?.displayName ?? roadmap.license)
    : null;
  const licenseUrl = roadmap.license
    ? LICENSE_REGISTRY.find((entry) => entry.id === roadmap.license)?.licenseUrl
    : undefined;
  const stepNodes = roadmapSteps(roadmap.root);
  return (
    <MemberActionsBoundary locale={locale}>
      {/* P1-30: if the router or a skip link scrolls this into view, the
          margin keeps the breadcrumb clear of the 64px sticky header. */}
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-pk-content scroll-mt-16 px-4 pb-16 pt-6 outline-none sm:px-6 sm:pt-10"
        data-roadmap-layout="timeline"
      >
        <JsonLd data={breadcrumbJsonLd(crumbs)} />
        <JsonLd
          data={guideJsonLd({
            title: roadmap.title,
            description: metaDescription(summary.text),
            path,
            dateModified: roadmap.updatedAt,
          })}
        />
        <RoadmapChecklist
          locale={locale}
          roadmapId={roadmap.id}
          root={roadmap.root}
          origin={derived ? "derived" : "original"}
          hero={
            <RoadmapHero
              locale={locale}
              // The roadmap title keeps its source language.
              crumbs={crumbs.map((crumb, index) =>
                index === crumbs.length - 1 ? { ...crumb, lang: "en" } : crumb,
              )}
              crumbLabel={t("breadcrumbs")}
              eyebrow={t("detailEyebrow")}
              title={roadmap.title}
              titleLang="en"
              summary={summary.text}
              summaryLang={summary.lang}
              summaryExtra={derived ? attribution("noEndorsement") : undefined}
              chips={{
                steps: page.stepCount,
                hours: totalEffortHours(stepNodes),
                openSources: allSourcesFreeAndOpen(
                  roadmapResources(roadmap.root),
                ),
                reviewedAt: null,
                // Prompt 68: starter chips; derived roadmaps have none.
                starter: derived
                  ? null
                  : pathChipValues(starterSteps(stepNodes)),
              }}
              favorite={{ targetId: roadmap.id, title: roadmap.title }}
              practice={
                <PracticeLink
                  locale={locale}
                  target={{
                    kind: "roadmap",
                    roleId: roadmap.roleId,
                    topicId: roadmap.topicId,
                  }}
                  // Prompt 70 P2-2: one primary (Continue), the other two
                  // outlined like "Save roadmap"; never bare text.
                  className={pkButtonVariants({
                    variant: "outline",
                    size: "lg",
                  })}
                >
                  <MessageSquareText aria-hidden />
                </PracticeLink>
              }
            />
          }
          pathIntro={
            <>
              <p className="max-w-pk-prose text-[15px] text-pk-ink-muted">
                {t("detailSubtitle")}
              </p>
              {derived || locale !== "en" ? (
                <SourceLanguageNotice locale={locale} />
              ) : null}
            </>
          }
        >
          <RoadmapSourceSection
            locale={locale}
            roadmap={roadmap}
            licenseLink={
              licenseUrl && license
                ? { href: licenseUrl, name: license }
                : undefined
            }
          />
          <RoadmapAbout
            locale={locale}
            sections={[]}
            facts={[
              {
                label: facts("detail.facts.steps"),
                value: new Intl.NumberFormat(locale).format(page.stepCount),
              },
              {
                label: facts("detail.facts.origin"),
                value: facts(
                  `detail.facts.originValues.${derived ? "derived" : "original"}`,
                ),
              },
              ...(license
                ? [
                    {
                      label: facts("detail.facts.license"),
                      value: <span lang="en">{license}</span>,
                    },
                  ]
                : []),
            ]}
          />
          <p>
            <Link prefetch={false} href={indexPath} className={pkTextLinkClass}>
              {t("backToIndex")}
            </Link>
          </p>
          <RoadmapLegalRow
            locale={locale}
            targetId={roadmap.id}
            title={roadmap.title}
            sourceLink={hasSourceSection(roadmap)}
          />
        </RoadmapChecklist>
      </main>
    </MemberActionsBoundary>
  );
}
