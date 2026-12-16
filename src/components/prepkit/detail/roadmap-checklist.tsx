import { ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

import { type Locale, localeConfigs, prefixLocale } from "@/lib/i18n/config";
import { isPermanentlyLinkOnly } from "@/lib/prepkit/ingestion";
import { licenseLabel } from "@/lib/prepkit/license-labels";

import { originalQuestionPath } from "@/lib/prepkit/original-question-index";
import { SOURCE_REPOSITORY_REGISTRY } from "@/lib/prepkit/registries";
import { stepDescription } from "@/lib/prepkit/roadmap-step-text";
import {
  roadmapChecklistModel,
  roadmapSteps,
  stepsUnder,
} from "@/lib/prepkit/roadmap-steps";
import {
  descriptionRepeatsOutcome,
  starterEffortHours,
  starterSteps,
  timelineGroups,
  timelineSteps,
} from "@/lib/prepkit/roadmap-timeline";
import { shownSummary } from "@/lib/prepkit/summary-boilerplate";
import type {
  PublicResource,
  PublicRoadmapNode,
} from "@/server/prepkit/roadmaps";
import { LINK_ONLY_LICENSE_ID, LinkOnlyLicense } from "../link-only-license";

import { MemberRoadmapAdditions } from "./member-roadmap-additions";
import {
  ExpandAllToggle,
  ProgressSummary,
  ResourceDisclosure,
  RoadmapProgressProvider,
  StarterPathToggle,
  StepNav,
  StickyProgress,
  TimelineGroupItem,
  TimelineStep,
} from "./roadmap-progress";

function safeHref(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/** A step's source description, or nothing for template filler (P1-30). */
function StepText({ text, className }: { text: string; className: string }) {
  const value = stepDescription(text);
  return value ? (
    <p className={className} lang="en" dir="auto">
      {value}
    </p>
  ) : null;
}

type Level = 3 | 4 | 5 | 6;

function headingLevel(level: number): Level {
  return Math.min(Math.max(level, 3), 6) as Level;
}

type Translate = (key: string, values?: Record<string, string>) => string;

/**
 * Prompt 64 P1-3 / P1-5, prompt 66 4.5: a linked listing's details panel:
 * the page's "why listed", a summary and one license line (license, author,
 * source), plus its PrepKit page. A link-only or share-alike source shows
 * no source description here, so no share-alike section is needed inline;
 * the reviewed PrepKit summary still shows.
 */
function ResourceDetails({
  locale,
  resource,
  internal,
  t,
  linkOnlyLicense,
}: {
  locale: Locale;
  resource: PublicResource;
  internal: string | null;
  t: { listing: Translate; directory: Translate; timeline: Translate };
  /** Prompt 70 P2-7: the shared "Linked only" status, rendered once. */
  linkOnlyLicense: ReactNode;
}) {
  if (resource.resourceType !== "listing") return null;
  const attribution = (resource.attribution ?? {}) as {
    party?: string;
    sourceUrl?: string;
  };
  const linkOnly =
    SOURCE_REPOSITORY_REGISTRY.find(
      (source) => source.id === resource.sourceRepo,
    )?.classification === "LINK_ONLY" ||
    isPermanentlyLinkOnly({ url: resource.url ?? "" });
  const editorial = shownSummary(resource.editorialSummaries?.[locale]);
  const description =
    !linkOnly && resource.license !== "cc-by-sa-4.0"
      ? shownSummary(resource.description)
      : null;
  const summary = editorial ?? description;
  const license = licenseLabel(resource.license);
  const party = attribution.party?.trim() || null;
  const source = safeHref(attribution.sourceUrl ?? resource.url);
  if (!resource.reason && !summary && !license && !party && !internal)
    return null;
  return (
    <ResourceDisclosure
      panelId={`resource-details-${resource.id}`}
      title={resource.title}
    >
      {resource.reason ? (
        <p data-directory-reason>
          <span className="font-semibold text-pk-ink">
            {t.directory("whyListed")}
          </span>{" "}
          {resource.reason}
        </p>
      ) : null}
      {summary ? (
        <p lang={editorial ? undefined : "en"} dir="auto">
          {editorial ? (
            <span className="font-medium text-pk-ink">
              {t.listing("prepkitSummary")}:{" "}
            </span>
          ) : null}
          {summary}
        </p>
      ) : null}
      {license || party || source ? (
        <div data-resource-license className="[&>*]:me-1.5">
          {license ? (
            resource.license === LINK_ONLY_LICENSE_ID ? (
              linkOnlyLicense
            ) : license.url ? (
              <a
                href={license.url}
                rel="license noopener noreferrer"
                target="_blank"
                lang="en"
                title={license.full}
                aria-label={`${license.short}, ${license.full}`}
                className="underline underline-offset-2"
              >
                {license.short}
              </a>
            ) : (
              <span lang="en" title={license.full}>
                {license.short}
              </span>
            )
          ) : null}
          {party ? (
            <>
              {license ? <span aria-hidden>·</span> : null}
              <bdi lang="en">{party}</bdi>
            </>
          ) : null}
          {source ? (
            <>
              {license || party ? <span aria-hidden>·</span> : null}
              <a
                href={source}
                rel="noopener noreferrer"
                target="_blank"
                className="underline underline-offset-2"
              >
                {t.listing("source")}
              </a>
            </>
          ) : null}
        </div>
      ) : null}
      {internal ? (
        <p>
          <Link
            prefetch={false}
            href={internal}
            className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4 hover:no-underline"
          >
            {t.timeline("prepkitPage")}
            <span className="sr-only" lang="en" dir="auto">
              {": "}
              {resource.title}
            </span>
          </Link>
        </p>
      ) : null}
    </ResourceDisclosure>
  );
}

/**
 * Prompt 66 4.5: a step's reading as stacked rows on an inset surface.
 * A listing's row opens the original site in a new tab and its details
 * panel links the PrepKit listing page; a question opens its PrepKit page.
 */
async function Resources({
  locale,
  node,
}: {
  locale: Locale;
  node: PublicRoadmapNode;
}) {
  if (!node.resources.length) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.progress",
  });
  const listing = await getTranslations({
    locale,
    namespace: "prepkit.ui.listing",
  });
  const directory = await getTranslations({
    locale,
    namespace: "prepkit.directory",
  });
  const timeline = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  const linkOnlyLicense = await LinkOnlyLicense({ locale });
  const row =
    "flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-pk px-4 py-3 text-[15px] font-medium text-pk-ink hover:text-pk-accent-text";
  return (
    <ul aria-label={t("resources")} className="space-y-2" data-step-resources>
      {node.resources.map((resource) => {
        const internal =
          resource.slug && resource.resourceType === "listing"
            ? `/${locale}/listings/${resource.slug}`
            : resource.slug && resource.resourceType === "question"
              ? `/${locale}/questions/${resource.slug}`
              : null;
        const external = safeHref(resource.url);
        const opensOriginal = external && resource.resourceType !== "question";
        return (
          <li
            key={resource.id}
            className="flex flex-wrap items-stretch rounded-pk border border-pk-line bg-pk-sunken"
          >
            {opensOriginal ? (
              <a
                href={external}
                rel="noopener noreferrer"
                target="_blank"
                className={row}
                data-resource-link
              >
                <span className="min-w-0 break-words" lang="en" dir="auto">
                  {resource.title}
                </span>
                <ExternalLink
                  aria-hidden
                  className="size-4 shrink-0 text-pk-ink-muted rtl:-scale-x-100"
                />
                <span className="sr-only">{listing("opensOriginal")}</span>
              </a>
            ) : internal ? (
              <Link
                prefetch={false}
                href={internal}
                className={row}
                data-resource-link
              >
                <span className="min-w-0 break-words" lang="en" dir="auto">
                  {resource.title}
                </span>
              </Link>
            ) : (
              <span className={row} lang="en" dir="auto">
                {resource.title}
              </span>
            )}
            <ResourceDetails
              locale={locale}
              resource={resource}
              internal={opensOriginal ? internal : null}
              t={{ listing, directory, timeline }}
              linkOnlyLicense={linkOnlyLicense}
            />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Prompt 64 P1-2: "Check yourself" under a step, PrepKit's own practice
 * questions for it, each linked with its estimated difficulty.
 */
async function CheckYourself({
  locale,
  node,
}: {
  locale: Locale;
  node: PublicRoadmapNode;
}) {
  if (!node.practice?.length) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.progress",
  });
  const q = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  return (
    <div data-check-yourself className="space-y-1 text-sm">
      <p className="font-semibold text-pk-ink">{t("checkYourself")}</p>
      <ul className="space-y-0.5">
        {node.practice.map((question) => (
          <li
            key={question.slug}
            className="flex flex-wrap items-center gap-x-2"
          >
            <Link
              prefetch={false}
              href={prefixLocale(originalQuestionPath(question.slug), locale)}
              className="inline-flex min-h-11 items-center text-pk-accent-text underline underline-offset-4 hover:no-underline"
            >
              {question.titles[locale] ?? question.titles.en}
            </Link>
            <span className="text-xs text-pk-ink-muted">
              {q("difficultyEstimate", {
                difficulty: registry(`difficultyLevels.${question.difficulty}`),
              })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The learning outcome in the page language when reviewed, else English. */
function outcomeOf(locale: Locale, node: PublicRoadmapNode) {
  const translated =
    locale === "en"
      ? node.learningOutcome
      : (node.learningOutcomeLocales?.[locale] ?? null);
  return { text: translated ?? node.learningOutcome, translated: !!translated };
}

/**
 * PrepKit's study advice for a node (3x prompt 10): the learning outcome in
 * the page language when a reviewed translation exists (otherwise the
 * English original, marked as such) and the estimated effort, labelled as
 * advice. Used for the "Before you start" card and group headings; steps
 * show the outcome as "You can:" and the effort in their header.
 */
async function StepAdvice({
  locale,
  node,
  className,
}: {
  locale: Locale;
  node: PublicRoadmapNode;
  className?: string;
}) {
  if (!node.learningOutcome && !node.effortHours) return null;
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.progress",
  });
  const outcome = outcomeOf(locale, node);
  return (
    <dl
      className={className}
      lang={localeConfigs[locale].tag}
      dir={localeConfigs[locale].dir}
    >
      {outcome.text ? (
        <div>
          <dt className="inline font-medium text-pk-ink">
            {t("learningOutcome")}
          </dt>{" "}
          <dd
            className="inline"
            {...(outcome.translated ? {} : { lang: "en", dir: "auto" })}
          >
            {outcome.text}
          </dd>
        </div>
      ) : null}
      {node.effortHours ? (
        <div>
          <dt className="inline font-medium text-pk-ink">{t("effortLabel")}</dt>{" "}
          <dd className="inline">
            {t("effortAdvice", { hours: node.effortHours })}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * Prompt 66 4.4-4.6: an open step's body. "You can:" and the learning
 * outcome first; the step description too unless the tested rule finds it
 * repeats the outcome (original PrepKit text only, never derived source
 * text); then the reading rows and "Check yourself".
 */
async function StepBody({
  locale,
  node,
  derived,
}: {
  locale: Locale;
  node: PublicRoadmapNode;
  derived: boolean;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  const outcome = outcomeOf(locale, node);
  const description = stepDescription(node.directAnswer);
  const showDescription =
    description &&
    (derived || !descriptionRepeatsOutcome(description, node.learningOutcome));
  return (
    <>
      {outcome.text ? (
        <p
          className="text-base leading-relaxed text-pk-ink"
          lang={localeConfigs[locale].tag}
          dir={localeConfigs[locale].dir}
          data-step-outcome
        >
          <strong className="font-semibold">{t("youCan")}</strong>{" "}
          <span {...(outcome.translated ? {} : { lang: "en", dir: "auto" })}>
            {outcome.text}
          </span>
        </p>
      ) : null}
      {showDescription ? (
        <p
          className="text-[15px] leading-relaxed text-pk-ink-muted"
          lang="en"
          dir="auto"
          data-step-description
        >
          {description}
        </p>
      ) : null}
      <Resources locale={locale} node={node} />
      <CheckYourself locale={locale} node={node} />
    </>
  );
}

/** "about 6 hours · 3 resources"; each part omitted when its data is missing. */
async function stepMeta(locale: Locale, node: PublicRoadmapNode) {
  const progress = await getTranslations({
    locale,
    namespace: "prepkit.detail.progress",
  });
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  const parts = [
    node.effortHours
      ? progress("effortAdvice", { hours: node.effortHours })
      : null,
    node.resources.length
      ? t("resourceCount", { count: node.resources.length })
      : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/**
 * One item on the path: a numbered step, or (prompt 66 1.7) a node with
 * children as an unnumbered group heading with its step counter, its own
 * text and reading, and its steps beneath it.
 */
/**
 * Prompt 68: "Starter step", text and shape (never colour alone), rendered
 * on the server so it shows without scripts. It sits inside the step's
 * header button, so the button's accessible name carries it.
 */
async function StarterBadge({ locale }: { locale: Locale }) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  return (
    <span
      data-starter-badge
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-pk-accent-text/40 bg-pk-accent-soft px-2.5 py-0.5 text-[13px] font-semibold leading-5 text-pk-accent-text"
    >
      <span aria-hidden>★</span>
      {t("starterBadge")}
    </span>
  );
}

async function PathItem({
  locale,
  node,
  level,
  derived,
}: {
  locale: Locale;
  node: PublicRoadmapNode;
  level: number;
  derived: boolean;
}) {
  if (!node.children.length)
    return (
      <TimelineStep
        nodeId={node.id}
        level={headingLevel(level)}
        meta={await stepMeta(locale, node)}
        badge={
          !derived && node.starter ? (
            <StarterBadge locale={locale} />
          ) : undefined
        }
      >
        <StepBody locale={locale} node={node} derived={derived} />
      </TimelineStep>
    );
  const t = await getTranslations({ locale, namespace: "prepkit.roadmaps" });
  const Heading = `h${headingLevel(level)}` as const;
  return (
    <TimelineGroupItem
      className="pb-2"
      nodeId={node.id}
      stepIds={stepsUnder(node).map((step) => step.id)}
      count={stepsUnder(node).length}
    >
      <div className="mb-4 ms-11 space-y-2 border-b border-pk-line pb-3 sm:ms-14">
        <Heading
          className="break-words text-xl font-semibold tracking-tight text-pk-ink"
          lang="en"
          dir="auto"
        >
          {node.title}
        </Heading>
        <p
          className="text-sm text-pk-ink-muted"
          lang={localeConfigs[locale].tag}
          dir={localeConfigs[locale].dir}
        >
          {t("card.steps", { count: stepsUnder(node).length })}
        </p>
        <StepText
          text={node.directAnswer}
          className="text-[15px] text-pk-ink-muted"
        />
        <StepAdvice
          locale={locale}
          node={node}
          className="space-y-0.5 text-sm text-pk-ink-muted"
        />
        <Resources locale={locale} node={node} />
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops list semantics when list-style is none. */}
      <ol role="list">
        {node.children.map((child) => (
          <PathItem
            key={child.id}
            locale={locale}
            node={child}
            level={level + 1}
            derived={derived}
          />
        ))}
      </ol>
    </TimelineGroupItem>
  );
}

/**
 * The roadmap's own introduction (its root) as a "Before you start" card:
 * no number, no checkbox, no status (prompt 64 P0-3, prompt 66 4.9), so the
 * step count stays N everywhere.
 */
async function BeforeYouStart({
  locale,
  node,
}: {
  locale: Locale;
  node: PublicRoadmapNode;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  return (
    <div
      className="space-y-3 rounded-pk-lg border border-dashed border-pk-line-strong bg-pk-sunken p-5"
      data-roadmap-intro={node.id}
    >
      <p className="text-[13px] font-semibold uppercase tracking-wide text-pk-ink-muted">
        {t("beforeYouStart")}
      </p>
      <h3
        className="break-words text-lg font-semibold tracking-tight text-pk-ink"
        lang="en"
        dir="auto"
      >
        {node.title}
      </h3>
      <StepText
        text={node.directAnswer}
        className="text-[15px] leading-relaxed text-pk-ink-muted"
      />
      <StepAdvice
        locale={locale}
        node={node}
        className="space-y-0.5 text-sm text-pk-ink-muted"
      />
      <Resources locale={locale} node={node} />
    </div>
  );
}

/**
 * Prompt 66: the roadmap as a guided timeline. One provider wraps the hero
 * (its Start/Continue button), the sidebar progress card and step list, the
 * mobile progress bar, the numbered path and whatever the page renders
 * after it, so every count comes from one step model. Step titles, bodies,
 * reading, attribution and the after-path content are all server HTML;
 * only completion, which card is open and the step in view are client
 * state.
 */
export async function RoadmapChecklist({
  locale,
  roadmapId,
  root,
  origin = "original",
  hero,
  pathIntro,
  children,
}: {
  locale: Locale;
  roadmapId: string;
  root: PublicRoadmapNode;
  origin?: "original" | "derived";
  /** The page hero, inside the provider so its button knows progress. */
  hero?: ReactNode;
  /** Shown under "Your path" before the steps (e.g. language notice). */
  pathIntro?: ReactNode;
  /** Main-column content after the path. */
  children?: ReactNode;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.detail.timeline",
  });
  // One model drives every count and every step (prompt 64 P0-3).
  const model = roadmapChecklistModel(root);
  const steps = timelineSteps(root);
  const groups = timelineGroups(root);
  const total = model.stepIds.length;
  const derived = origin === "derived";
  // Prompt 68: a starter track exists only on PrepKit-written roadmaps.
  const starter = derived ? [] : starterSteps(roadmapSteps(root));
  const starterHours = derived ? null : starterEffortHours(roadmapSteps(root));
  const chrome = {
    lang: localeConfigs[locale].tag,
    dir: localeConfigs[locale].dir,
  };
  return (
    <RoadmapProgressProvider
      roadmapId={roadmapId}
      nodeIds={model.stepIds}
      steps={steps.map(({ id, title, number, anchor, sectionId }) => ({
        id,
        title,
        number,
        anchor,
        sectionId,
      }))}
      groups={groups}
      starterIds={starter.map((step) => step.id)}
    >
      {/* Without scripts every closed body is shown (prompt 66 1.6). */}
      <noscript>
        <style>
          {
            "[data-step-body][hidden],[data-resource-details][hidden]{display:block!important}[data-starter-toggle]{display:none!important}"
          }
        </style>
      </noscript>
      {/* Desktop: the hero and the path share the main column and the
          progress sidebar sticks beside both (PR-3); below 1024px the
          order is hero, progress card, path. */}
      <div
        className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(35rem,1fr)_17.5rem] lg:grid-rows-[auto_1fr]"
        {...chrome}
      >
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">{hero}</div>
        <aside
          aria-labelledby="roadmap-progress"
          className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100dvh-6rem)] lg:self-start"
          data-roadmap-sidebar
        >
          <section
            className="rounded-pk-lg border border-pk-line bg-pk-surface p-5"
            data-progress-card
          >
            <ProgressSummary
              locale={locale}
              total={total}
              heading={
                <h2
                  id="roadmap-progress"
                  className="text-base font-semibold text-pk-ink"
                >
                  {t("progressTitle")}
                </h2>
              }
            />
          </section>
          <nav
            aria-labelledby="roadmap-on-this-page"
            className="hidden min-h-0 flex-col gap-2 lg:flex"
            data-step-nav
          >
            <h2
              id="roadmap-on-this-page"
              className="px-2 text-sm font-semibold text-pk-ink"
            >
              {t("onThisPage")}
            </h2>
            <div className="-me-2 min-h-0 overflow-y-auto pe-2">
              <StepNav />
            </div>
          </nav>
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-2 lg:pt-4">
          <StickyProgress total={total} />
          {/* Its own spaced wrapper: the mobile bar is display:none on
              desktop and must not add a gap above the path there. */}
          <div className="mt-14 space-y-14 lg:mt-0">
            <section
              aria-labelledby="roadmap-your-path"
              className="space-y-6"
              data-roadmap-path
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="roadmap-your-path"
                  className="text-2xl font-semibold tracking-tight text-pk-ink"
                >
                  {t("yourPath")}
                </h2>
                <ExpandAllToggle />
              </div>
              {starter.length ? (
                <StarterPathToggle
                  hint={
                    starterHours !== null
                      ? t("starterHint", {
                          count: starter.length,
                          hours: starterHours,
                        })
                      : t("starterHintNoHours", { count: starter.length })
                  }
                />
              ) : null}
              {pathIntro}
              {/* Chrome stays in the page language; each source-language
                  title and text carries its own lang and dir. */}
              <div className="space-y-6">
                <BeforeYouStart locale={locale} node={root} />
                {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops list semantics when list-style is none. */}
                <ol role="list" aria-label={t("yourPath")}>
                  {root.children.map((child) => (
                    <PathItem
                      key={child.id}
                      locale={locale}
                      node={child}
                      level={3}
                      derived={derived}
                    />
                  ))}
                </ol>
              </div>
              <MemberRoadmapAdditions locale={locale} roadmapId={roadmapId} />
            </section>
            {children}
          </div>
        </div>
      </div>
    </RoadmapProgressProvider>
  );
}
