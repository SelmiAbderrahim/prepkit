import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { cache } from "react";

import { Breadcrumb } from "@/components/prepkit/breadcrumb";
import { pkButtonVariants } from "@/components/prepkit/button";
import { StatePanel } from "@/components/prepkit/state-panel";
import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, parseLocale, prefixLocale } from "@/lib/i18n/config";
import { guideTarget } from "@/lib/prepkit/guide/entry";
import { prepkitMetadata } from "@/lib/prepkit/metadata";
import { PREPKIT_PATHS } from "@/lib/prepkit/navigation";
import {
  PATH_EXPERIENCE,
  PATH_FOCUS,
  PATH_HOURS_PER_WEEK,
  PATH_PICKER_PATH,
  type ParsedPathParams,
  type PathAnswers,
  type PathFocus,
  type PathPickerField,
  type PathRoadmap,
  type PathSuggestion,
  parsePathParams,
  pathPickerRoles,
  pickPath,
} from "@/lib/prepkit/path-picker";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { cn } from "@/lib/utils";
import { readRoadmapIndex } from "@/server/prepkit/roadmap-pages";

/**
 * Prompt 68: `/roadmaps/start`, the path picker. A plain GET form (works
 * without scripts); the server validates the answers, runs the pure scorer
 * and renders the suggestion. Answers are never stored, logged or sent to
 * analytics by PrepKit. The bare page is an index target; a page with
 * answers is `noindex, follow` with its canonical on the bare page.
 */
export type PathPickerProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const loadRoadmaps = cache(
  async (): Promise<
    { kind: "ok"; roadmaps: PathRoadmap[] } | { kind: "error" }
  > => {
    try {
      const { items } = await readRoadmapIndex();
      return {
        kind: "ok",
        roadmaps: items.map((item) => ({
          slug: item.slug,
          title: item.title,
          href: item.href,
          roleId: item.roleId,
          topicId: item.topicId,
          origin: item.origin,
          rolePage: item.linkKind === "directory",
          stepCount: item.stepCount,
          starterStepCount: item.starterStepCount,
          stepEffortHours: item.stepEffortHours,
          starterEffortHours: item.starterEffortHours,
        })),
      };
    } catch {
      return { kind: "error" };
    }
  },
);

async function read(
  query: Record<string, string | string[] | undefined>,
): Promise<
  | { kind: "error" }
  | { kind: "ok"; roadmaps: PathRoadmap[]; parsed: ParsedPathParams }
> {
  const loaded = await loadRoadmaps();
  if (loaded.kind === "error") return loaded;
  return {
    ...loaded,
    parsed: parsePathParams(query, pathPickerRoles(loaded.roadmaps)),
  };
}

export async function pathPickerMetadata({
  params,
  searchParams,
}: PathPickerProps): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.pathPicker" });
  const result = await read(await searchParams);
  return prepkitMetadata({
    locale,
    path: PATH_PICKER_PATH,
    title: t("metaTitle"),
    description: t("metaDescription"),
    visibility:
      result.kind === "ok" &&
      result.roadmaps.length > 0 &&
      result.parsed.state === "empty"
        ? "public"
        : "utility",
  });
}

const optionClass =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-pk border border-pk-line bg-pk-surface px-3 py-2 text-sm text-pk-ink hover:border-pk-line-strong has-[:checked]:border-pk-accent has-[:checked]:bg-pk-accent-soft has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pk-focus";

function Field({
  name,
  legend,
  options,
  checked,
  invalid,
  error,
  columns,
}: {
  name: PathPickerField;
  legend: string;
  options: { value: string; label: string }[];
  checked: string | undefined;
  invalid: boolean;
  error: string;
  columns?: string;
}) {
  return (
    <fieldset
      id={`pk-path-${name}`}
      className="space-y-3"
      aria-describedby={invalid ? `pk-path-${name}-error` : undefined}
      data-path-field={name}
    >
      <legend className="text-base font-semibold text-pk-ink">{legend}</legend>
      {invalid ? (
        <p id={`pk-path-${name}-error`} className="text-sm text-pk-danger">
          {error}
        </p>
      ) : null}
      <div className={cn("grid gap-2 sm:grid-cols-2", columns)}>
        {options.map((option) => (
          <label key={option.value} className={optionClass}>
            <input
              type="radio"
              name={name}
              value={option.value}
              defaultChecked={checked === option.value}
              required
              className="size-4 shrink-0 accent-[hsl(var(--pk-accent))]"
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Catalog key of each focus answer (`prepkit.pathPicker.focus.*`). */
const FOCUS_KEY = {
  coding: "coding",
  "system-design": "systemDesign",
  behavioral: "behavioral",
  "role-skills": "roleSkills",
} as const satisfies Record<PathFocus, string>;

async function SuggestionCard({
  locale,
  suggestion,
  hoursPerWeek,
  primary,
  explanation,
}: {
  locale: Locale;
  suggestion: PathSuggestion;
  hoursPerWeek: number;
  primary: boolean;
  /** Prompt 70 P2-5: why this follows from the answers (primary card). */
  explanation?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.pathPicker" });
  const Heading = primary ? "h3" : "h4";
  const reason =
    suggestion.reason === "roleAndFocus"
      ? t("reason.roleAndFocus")
      : suggestion.reason === "role"
        ? t("reason.role")
        : t("reason.focus");
  return (
    <article
      className={cn(
        "space-y-3 rounded-pk-lg border bg-pk-surface p-5",
        primary ? "border-pk-accent" : "border-pk-line",
      )}
      data-path-suggestion={suggestion.slug}
      data-path-primary={primary ? "" : undefined}
      {...(primary ? guideTarget("path.suggestion") : {})}
    >
      <Heading
        className="text-lg font-semibold tracking-tight text-pk-ink"
        lang="en"
        dir="auto"
      >
        {suggestion.title}
      </Heading>
      <p className="text-sm text-pk-ink-muted">{reason}</p>
      {explanation ? (
        <p className="text-sm text-pk-ink-muted" data-path-explanation>
          {explanation}
        </p>
      ) : null}
      <ul className="space-y-1 text-sm text-pk-ink">
        <li data-path-steps data-path-scope={suggestion.scope}>
          {suggestion.scope === "starter"
            ? t("starterSteps", { count: suggestion.steps })
            : suggestion.scope === "afterStarter"
              ? t("afterStarterSteps", { count: suggestion.steps })
              : t("steps", { count: suggestion.steps })}
        </li>
        <li data-path-estimate>
          {suggestion.weeks !== null && suggestion.hours !== null
            ? t("estimate", {
                weeks: suggestion.weeks,
                perWeek: hoursPerWeek,
                total: suggestion.hours,
              })
            : t("noEstimate")}
        </li>
      </ul>
      {suggestion.starter ? (
        <p
          className="rounded-pk border border-pk-line bg-pk-sunken p-3 text-sm text-pk-ink"
          data-path-starter-hint
        >
          {t("starterHint", { count: suggestion.steps })}
        </p>
      ) : suggestion.scope === "afterStarter" ? (
        <p
          className="rounded-pk border border-pk-line bg-pk-sunken p-3 text-sm text-pk-ink"
          data-path-after-starter-hint
        >
          {t("afterStarterHint", {
            skipped: suggestion.startStep - 1,
            start: suggestion.startStep,
          })}
        </p>
      ) : null}
      <p>
        <Link
          prefetch={false}
          href={prefixLocale(suggestion.href, locale)}
          className={pkButtonVariants({
            variant: primary ? "primary" : "secondary",
          })}
        >
          {t("open")}
          <span className="sr-only" lang="en">
            {`: ${suggestion.title}`}
          </span>
        </Link>
      </p>
    </article>
  );
}

export async function PathPickerPage({
  params,
  searchParams,
}: PathPickerProps) {
  const locale: Locale = parseLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "prepkit.pathPicker" });
  const roadmapsT = await getTranslations({
    locale,
    namespace: "prepkit.roadmaps",
  });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  const result = await read(await searchParams);
  const pagePath = prefixLocale(PATH_PICKER_PATH, locale);
  const indexPath = prefixLocale(PREPKIT_PATHS.roadmaps, locale);
  const crumbs = [
    { name: "PrepKit", url: prefixLocale("/", locale) },
    { name: roadmapsT("heading"), url: indexPath },
    { name: t("breadcrumb"), url: pagePath },
  ];
  const parsed: ParsedPathParams =
    result.kind === "ok" ? result.parsed : { state: "empty" };
  const values: Partial<PathAnswers> =
    parsed.state === "valid"
      ? parsed.answers
      : parsed.state === "invalid"
        ? parsed.values
        : {};
  const invalid = new Set<PathPickerField>(
    parsed.state === "invalid" ? parsed.invalid : [],
  );
  const suggestion =
    result.kind === "ok" && parsed.state === "valid"
      ? pickPath(parsed.answers, result.roadmaps)
      : null;
  const errors: Record<PathPickerField, string> = {
    role: t("errors.role"),
    experience: t("errors.experience"),
    hours: t("errors.hours"),
    focus: t("errors.focus"),
  };
  const roles =
    result.kind === "ok"
      ? pathPickerRoles(result.roadmaps)
          .map((id) => ({ value: id, label: registry(`roles.${id}`) }))
          .sort((a, b) => a.label.localeCompare(b.label, locale))
      : [];
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-pk-content flex-1 space-y-8 px-4 py-8 outline-none sm:px-6"
      data-path-picker
    >
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <Breadcrumb label={roadmapsT("breadcrumbs")} items={crumbs} />
      <header className="max-w-pk-prose space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight text-pk-ink sm:text-3xl">
          {t("heading")}
        </h1>
        <p className="text-pk-ink-muted">{t("intro")}</p>
      </header>
      {result.kind === "error" ? (
        <StatePanel
          kind="error"
          live
          title={t("errorTitle")}
          body={t("errorBody")}
          primaryAction={
            <a href={pagePath} className={pkButtonVariants()}>
              {t("retry")}
            </a>
          }
        />
      ) : (
        <>
          {invalid.size ? (
            <section
              role="alert"
              aria-labelledby="pk-path-errors"
              className="max-w-pk-prose space-y-2 rounded-pk-lg border border-pk-danger/40 bg-pk-sunken p-4"
              data-path-errors
            >
              <h2 id="pk-path-errors" className="text-base font-semibold">
                {t("errorSummary")}
              </h2>
              <ul className="ms-5 list-disc space-y-1 text-sm">
                {[...invalid].map((field) => (
                  <li key={field}>
                    <a
                      href={`#pk-path-${field}`}
                      className="underline underline-offset-4"
                    >
                      {errors[field]}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {parsed.state === "valid" ? (
            <section
              aria-labelledby="pk-path-result"
              className="max-w-pk-prose space-y-4"
              data-path-result
              {...guideTarget("path.result")}
            >
              <h2
                id="pk-path-result"
                className="text-xl font-semibold tracking-tight"
              >
                {t("resultHeading")}
              </h2>
              {suggestion ? (
                <>
                  {
                    await SuggestionCard({
                      locale,
                      suggestion: suggestion.primary,
                      hoursPerWeek: parsed.answers.hoursPerWeek,
                      primary: true,
                      explanation: [
                        suggestion.primary.scope === "starter"
                          ? t("explainStarter")
                          : suggestion.primary.scope === "afterStarter"
                            ? t("explainAfterStarter")
                            : suggestion.experience === "some"
                              ? t("explainFull")
                              : t("explainFullNoStarter"),
                        t("focusChosen", {
                          focus: t(`focus.${FOCUS_KEY[suggestion.focus]}`),
                        }),
                      ].join(" "),
                    })
                  }
                  {suggestion.focusPick ? (
                    <div className="space-y-3" data-path-focus-pick>
                      <h3 className="text-base font-semibold">
                        {t("focusPickHeading", {
                          focus: t(`focus.${FOCUS_KEY[suggestion.focus]}`),
                        })}
                      </h3>
                      <p className="text-sm text-pk-ink-muted">
                        {t("focusPickBody")}
                      </p>
                      {
                        await SuggestionCard({
                          locale,
                          suggestion: suggestion.focusPick,
                          hoursPerWeek: parsed.answers.hoursPerWeek,
                          primary: false,
                        })
                      }
                    </div>
                  ) : null}
                  {suggestion.alternates.length ? (
                    <div className="space-y-3">
                      <h3 className="text-base font-semibold">
                        {t("alternatesHeading")}
                      </h3>
                      {
                        await Promise.all(
                          suggestion.alternates.map((item) =>
                            SuggestionCard({
                              locale,
                              suggestion: item,
                              hoursPerWeek: parsed.answers.hoursPerWeek,
                              primary: false,
                            }),
                          ),
                        )
                      }
                    </div>
                  ) : null}
                </>
              ) : (
                <StatePanel
                  kind="empty"
                  title={t("noResultTitle")}
                  body={t("noResultBody")}
                  primaryAction={
                    <Link
                      prefetch={false}
                      href={indexPath}
                      className={pkButtonVariants()}
                    >
                      {t("browseAll")}
                    </Link>
                  }
                />
              )}
              <p className="text-sm text-pk-ink-muted" data-path-honest>
                {t("honest")}
              </p>
            </section>
          ) : null}
          <form
            method="get"
            action={pagePath}
            className="max-w-pk-prose space-y-8"
            aria-labelledby="pk-path-form"
            data-path-form
            {...guideTarget("path.form")}
          >
            <h2 id="pk-path-form" className="text-xl font-semibold">
              {parsed.state === "valid" ? t("changeAnswers") : t("formHeading")}
            </h2>
            <Field
              name="role"
              legend={t("roleLegend")}
              options={roles}
              checked={values.role}
              invalid={invalid.has("role")}
              error={errors.role}
            />
            <Field
              name="experience"
              legend={t("experienceLegend")}
              options={PATH_EXPERIENCE.map((value) => ({
                value,
                label:
                  value === "new"
                    ? t("experience.new")
                    : value === "some"
                      ? t("experience.some")
                      : t("experience.experienced"),
              }))}
              checked={values.experience}
              invalid={invalid.has("experience")}
              error={errors.experience}
              columns="sm:grid-cols-3"
            />
            <Field
              name="hours"
              legend={t("hoursLegend")}
              options={PATH_HOURS_PER_WEEK.map((value) => ({
                value: String(value),
                label: t("hoursOption", { hours: value }),
              }))}
              checked={
                values.hoursPerWeek !== undefined
                  ? String(values.hoursPerWeek)
                  : undefined
              }
              invalid={invalid.has("hours")}
              error={errors.hours}
              columns="sm:grid-cols-4"
            />
            <Field
              name="focus"
              legend={t("focusLegend")}
              options={PATH_FOCUS.map((value) => ({
                value,
                label:
                  value === "coding"
                    ? t("focus.coding")
                    : value === "system-design"
                      ? t("focus.systemDesign")
                      : value === "behavioral"
                        ? t("focus.behavioral")
                        : t("focus.roleSkills"),
              }))}
              checked={values.focus}
              invalid={invalid.has("focus")}
              error={errors.focus}
            />
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={pkButtonVariants()}>
                {t("submit")}
              </button>
              {parsed.state !== "empty" ? (
                <a
                  href={pagePath}
                  className={pkButtonVariants({ variant: "ghost" })}
                >
                  {t("reset")}
                </a>
              ) : null}
            </div>
            <p className="text-sm text-pk-ink-muted" data-path-privacy>
              {t("privacy")}
            </p>
          </form>
        </>
      )}
    </main>
  );
}

/**
 * Prompt 68: the entry to the path picker from the roadmap index and the
 * role hub guide. A plain link; nothing is stored or tracked.
 */
export async function PathPickerEntry({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit.pathPicker" });
  return (
    <aside
      aria-labelledby="pk-path-entry"
      className={cn(
        "flex flex-col gap-2 rounded-pk-lg border border-pk-line bg-pk-surface p-4 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
      data-path-picker-entry
    >
      <div className="space-y-1">
        <h2 id="pk-path-entry" className="text-base font-semibold text-pk-ink">
          {t("entryTitle")}
        </h2>
        <p className="text-sm text-pk-ink-muted">{t("entryBody")}</p>
      </div>
      <Link
        prefetch={false}
        href={prefixLocale(PATH_PICKER_PATH, locale)}
        className={pkButtonVariants({ variant: "secondary" })}
      >
        {t("entryLink")}
      </Link>
    </aside>
  );
}
