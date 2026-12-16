import { MessageSquareText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";

import { pkButtonVariants } from "@/components/prepkit/button";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  type CatalogQuestion,
  questionPracticePath,
} from "@/lib/prepkit/question-modes";
import { cn } from "@/lib/utils";

import { AttributionFooter } from "../attribution-footer";
import { LicenseNotice } from "../notices";

const chip =
  "inline-flex min-h-7 items-center rounded-full border border-pk-line bg-pk-sunken px-2.5 text-xs font-medium text-pk-ink";

/**
 * One approved question on the public index (prompt 61 P2.3). The title and
 * credit stay in their source language; labels are localized. Practice this
 * hands the slug to the practice page, which re-validates it on the server.
 * The Save leaf is passed in by the page that mounts the member boundary.
 */
export async function QuestionCard({
  locale,
  question,
  save,
  headingLevel = 2,
  className,
  noticeOnPage = false,
}: {
  locale: Locale;
  question: CatalogQuestion;
  save?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
  /** Prompt 64 P1-5: the page renders `PageLicenses`; link the notice. */
  noticeOnPage?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "prepkit" });
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-pk-lg border border-pk-line bg-pk-surface p-5 shadow-pk-sm sm:p-6",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <MessageSquareText
          aria-hidden
          className="mt-1 size-5 shrink-0 text-pk-accent-text"
        />
        <Heading className="min-w-0 flex-1 text-lg font-semibold leading-snug text-pk-ink">
          <Link
            prefetch={false}
            href={prefixLocale(
              `/questions/${encodeURIComponent(question.slug)}`,
              locale,
            )}
            className="break-words underline-offset-4 hover:underline"
            lang="en"
            dir="auto"
          >
            {question.title}
          </Link>
        </Heading>
      </div>
      <dl className="flex flex-wrap gap-2">
        <div className="flex">
          <dt className="sr-only">{t("questions.card.topic")}</dt>
          <dd className={chip}>{t(`registries.topics.${question.topicId}`)}</dd>
        </div>
        <div className="flex">
          <dt className="sr-only">{t("questions.card.difficulty")}</dt>
          <dd className={chip}>
            {t(`registries.difficultyLevels.${question.difficulty}`)}
          </dd>
        </div>
        <div className="flex">
          <dt className="sr-only">{t("questions.card.mode")}</dt>
          <dd className={cn(chip, !question.mode && "text-pk-ink-muted")}>
            {question.mode
              ? t(`interview.modes.${question.mode}`)
              : t("questions.card.noMode")}
          </dd>
        </div>
      </dl>
      {question.companies.length ? (
        <p className="text-sm text-pk-ink-muted">
          <span className="font-medium text-pk-ink">
            {t("questions.card.companies")}
          </span>{" "}
          {question.companies.map((company, index) => (
            <span key={company.slug}>
              {index ? ", " : null}
              <bdi lang="en">{company.name}</bdi>
            </span>
          ))}
        </p>
      ) : null}
      {question.license === "cc-by-sa-4.0" ? (
        <LicenseNotice
          locale={locale}
          variant="share-alike"
          license={question.license}
          work={question.title}
          author={question.attribution.party}
        />
      ) : null}
      <AttributionFooter
        locale={locale}
        compact
        noticeOnPage={noticeOnPage}
        source={{
          ...question.attribution,
          license: question.license,
          sourceRepo: question.sourceRepo,
          sourceCommit: question.sourceCommit,
          lastSynced: question.lastSynced,
          record: { kind: "question" },
        }}
      />
      <div className="mt-auto flex flex-wrap items-center gap-3">
        <Link
          prefetch={false}
          href={prefixLocale(
            questionPracticePath(question.slug, question.mode),
            locale,
          )}
          className={pkButtonVariants()}
        >
          {t("questions.card.practice")}
          <span className="sr-only">
            : <span lang="en">{question.title}</span>
          </span>
        </Link>
        {save}
      </div>
    </article>
  );
}
