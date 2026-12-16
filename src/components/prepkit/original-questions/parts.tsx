import { NotebookPen } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { type Locale, prefixLocale } from "@/lib/i18n/config";
import { originalQuestionPath } from "@/lib/prepkit/original-question-index";
import type { OriginalQuestionKind } from "@/lib/prepkit/original-questions";
import { cn } from "@/lib/utils";

/**
 * Shared pieces for PrepKit original practice questions (content-depth
 * program, 2026-12-09). Every surface that shows one renders the label:
 * PrepKit editors wrote it, and it is not reported as asked by any company.
 * Difficulty is always shown as PrepKit's estimate.
 */
export const originalChipClass =
  "inline-flex min-h-7 items-center rounded-full border border-pk-line bg-pk-sunken px-2.5 text-xs font-medium text-pk-ink";

/**
 * Synchronous so it renders inside any server tree (and test harness); the
 * caller passes `prepkit.originalQuestions.label`.
 */
export function OriginalQuestionLabel({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  return (
    <p
      data-original-question-label
      className={cn(
        "flex items-start gap-2 rounded-pk-lg border border-pk-line bg-pk-sunken p-3 text-sm text-pk-ink",
        className,
      )}
    >
      <NotebookPen
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-pk-accent-text"
      />
      <span>{text}</span>
    </p>
  );
}

export type OriginalChipInput = {
  kind: OriginalQuestionKind;
  topicId: string;
  languageId: string | null;
  difficulty: string;
  patternId?: string | null;
};

/** Kind, topic, language, difficulty (PrepKit's estimate) and pattern. */
export async function OriginalQuestionChips({
  locale,
  question,
  showPattern = false,
}: {
  locale: Locale;
  question: OriginalChipInput;
  showPattern?: boolean;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.originalQuestions",
  });
  const registry = await getTranslations({
    locale,
    namespace: "prepkit.registries",
  });
  const chips = [
    { label: t("chips.kind"), value: t(`kinds.${question.kind}`) },
    {
      label: t("chips.topic"),
      value: registry(`topics.${question.topicId}`),
    },
    ...(question.languageId
      ? [
          {
            label: t("chips.language"),
            value: registry(`languages.${question.languageId}`),
          },
        ]
      : []),
    {
      label: t("chips.difficulty"),
      value: t("difficultyEstimate", {
        difficulty: registry(`difficultyLevels.${question.difficulty}`),
      }),
    },
    ...(showPattern && question.patternId
      ? [
          {
            label: t("chips.pattern"),
            value: registry(`topics.${question.patternId}`),
          },
        ]
      : []),
  ];
  return (
    <dl className="flex flex-wrap gap-2">
      {chips.map((chip) => (
        <div key={chip.label} className="flex">
          <dt className="sr-only">{chip.label}</dt>
          <dd className={originalChipClass}>{chip.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export type OriginalListItem = {
  slug: string;
  difficulty: string;
  titles: Record<string, string>;
};

/**
 * Title links to the detail page with the difficulty estimate beside them.
 * `difficulty` returns the caller's localized "PrepKit's estimate" label.
 */
export function OriginalQuestionLinks({
  locale,
  items,
  difficulty,
  className,
}: {
  locale: Locale;
  items: readonly OriginalListItem[];
  difficulty: (id: string) => string;
  className?: string;
}) {
  return (
    <ul className={cn("space-y-2", className)}>
      {items.map((item) => (
        <li
          key={item.slug}
          className="flex flex-wrap items-center gap-x-3 gap-y-1"
        >
          <Link
            prefetch={false}
            className="inline-flex min-h-11 min-w-11 items-center underline"
            href={prefixLocale(originalQuestionPath(item.slug), locale)}
          >
            {item.titles[locale] ?? item.titles.en ?? item.slug}
          </Link>
          <span className={originalChipClass}>
            {difficulty(item.difficulty)}
          </span>
        </li>
      ))}
    </ul>
  );
}
