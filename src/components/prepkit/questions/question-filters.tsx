import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { pkButtonVariants } from "@/components/prepkit/button";
import { pkControlClass } from "@/components/prepkit/field";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { INTERVIEW_MODES } from "@/lib/prepkit/interview";
import {
  type QuestionIndexFilters,
  hasQuestionFilters,
} from "@/lib/prepkit/question-modes";

export type QuestionFacets = {
  topics: Array<{ id: string; count: number }>;
  difficulties: Array<{ id: string; count: number }>;
  companies: Array<{ slug: string; name: string; count: number }>;
  modes: Array<{ id: string; count: number }>;
};

const control = pkControlClass;

/**
 * Server-rendered GET form for the question index: it works without
 * JavaScript, and every choice comes from what approved questions actually
 * have. Company choices exist only where reviewed evidence links a question
 * to an approved company.
 */
export async function QuestionFilters({
  locale,
  filters,
  facets,
}: {
  locale: Locale;
  filters: QuestionIndexFilters;
  facets: QuestionFacets;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const action = prefixLocale("/questions", locale);
  const modeCount = (id: string) =>
    facets.modes.find((mode) => mode.id === id)?.count ?? 0;
  return (
    <form
      method="get"
      action={action}
      aria-labelledby="pk-question-filters"
      className="space-y-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm"
    >
      <h2 id="pk-question-filters" className="text-base font-semibold">
        {t("questions.filters.heading")}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          {t("questions.filters.mode")}
          <select
            name="mode"
            defaultValue={filters.mode ?? ""}
            className={control}
            aria-describedby="pk-question-mode-help"
          >
            <option value="">{t("questions.filters.any")}</option>
            {INTERVIEW_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t("questions.filters.option", {
                  label: t(`interview.modes.${mode}`),
                  count: modeCount(mode),
                })}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          {t("questions.filters.company")}
          <select
            name="company"
            defaultValue={filters.company ?? ""}
            className={control}
            aria-describedby="pk-question-company-help"
          >
            <option value="">{t("questions.filters.any")}</option>
            {facets.companies.map((company) => (
              <option key={company.slug} value={company.slug}>
                {t("questions.filters.option", {
                  label: company.name,
                  count: company.count,
                })}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          {t("questions.filters.difficulty")}
          <select
            name="difficulty"
            defaultValue={filters.difficulty ?? ""}
            className={control}
          >
            <option value="">{t("questions.filters.any")}</option>
            {facets.difficulties.map((difficulty) => (
              <option key={difficulty.id} value={difficulty.id}>
                {t("questions.filters.option", {
                  label: t(`registries.difficultyLevels.${difficulty.id}`),
                  count: difficulty.count,
                })}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
          {t("questions.filters.topic")}
          <select
            name="topic"
            defaultValue={filters.topic ?? ""}
            className={control}
          >
            <option value="">{t("questions.filters.any")}</option>
            {facets.topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {t("questions.filters.option", {
                  label: t(`registries.topics.${topic.id}`),
                  count: topic.count,
                })}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p id="pk-question-mode-help" className="text-xs text-pk-ink-muted">
        {t("questions.filters.modeHelp")}
      </p>
      <p id="pk-question-company-help" className="text-xs text-pk-ink-muted">
        {t("questions.filters.companyHelp")}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={pkButtonVariants()}>
          {t("questions.filters.apply")}
        </button>
        {hasQuestionFilters(filters) ? (
          <Link
            href={action}
            className={pkButtonVariants({ variant: "secondary" })}
          >
            {t("questions.filters.clear")}
          </Link>
        ) : null}
      </div>
    </form>
  );
}
