"use client";

import { PkButton } from "@/components/prepkit/button";
import { PkRadio, PkSelect } from "@/components/prepkit/choice";
import { pkControlClass } from "@/components/prepkit/field";
import type { InterviewSettings } from "@/lib/prepkit/interview";
import {
  type PracticeQuestion,
  QUESTION_SEARCH_MAX,
  type QuestionCatalogFilters,
  topicsForMode,
} from "@/lib/prepkit/question-modes";
import { LICENSE_REGISTRY } from "@/lib/prepkit/registries";
import { trpc } from "@/lib/trpc/client";
import { Search, Shuffle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

type RandomState = "idle" | "pending" | "exhausted" | "empty" | "failed";
const DIFFICULTIES = ["easy", "medium", "hard"] as const;
const SEARCH_DELAY_MS = 300;

/**
 * P2.2 / prompt 62 P1-5: a compact picker over approved catalog questions
 * for one mode, reusing the public `companyQuestions.questionCatalog` read
 * (with a title search, difficulty and topic) and the `randomQuestion` read
 * that skips the member's last 40 practiced catalog questions. A random
 * pick, or a preselected question, opens the catalog page that holds it
 * (`around`), scrolls it into view and moves focus to its radio. Titles and
 * credit stay in their source language. The server checks the chosen
 * question again when the session is created.
 */
export function SetupQuestionPicker({
  mode,
  selected,
  onPick,
}: {
  mode: InterviewSettings["mode"];
  selected: PracticeQuestion | null;
  onPick: (question: PracticeQuestion) => void;
}) {
  const t = useTranslations("prepkit.practice");
  const i = useTranslations("prepkit.interview");
  const f = useTranslations("prepkit.questions.filters");
  const r = useTranslations("prepkit.registries");
  const id = useId().replace(/:/g, "");
  const list = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<
    NonNullable<QuestionCatalogFilters["difficulty"]> | ""
  >("");
  const [topic, setTopic] = useState<
    NonNullable<QuestionCatalogFilters["topic"]> | ""
  >("");
  const [page, setPage] = useState(1);
  // Open on the page holding the current choice (or a random pick).
  const [around, setAround] = useState<string | undefined>(selected?.id);
  const [reveal, setReveal] = useState<string | null>(null);
  const [random, setRandom] = useState<RandomState>("idle");
  const [picked, setPicked] = useState<string | null>(null);
  const busy = useRef(false);
  const utils = trpc.useUtils();
  const filters: QuestionCatalogFilters = {
    mode,
    ...(search ? { query: search } : {}),
    ...(difficulty ? { difficulty } : {}),
    ...(topic ? { topic } : {}),
  };
  const catalog = trpc.companyQuestions.questionCatalog.useQuery(
    { ...filters, page, ...(around ? { around } : {}) },
    { retry: false, refetchOnWindowFocus: false },
  );
  const items = (catalog.data?.items ?? []).filter(
    (item) => item.mode === mode,
  );
  const shownPage = catalog.data?.page ?? page;
  const pageCount = catalog.data?.pageCount ?? 1;
  const filtered = Boolean(search || difficulty || topic);

  useEffect(() => {
    const next = typed.trim();
    if (next === search) return;
    const timer = window.setTimeout(() => {
      setSearch(next);
      setPage(1);
      setAround(undefined);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [typed, search]);

  // P1-5: once the page holding the pick is on screen, bring it into view
  // and focus its radio, so keyboard and screen reader users land on it.
  useEffect(() => {
    if (!reveal || !catalog.data) return;
    const radio = list.current?.querySelector<HTMLInputElement>(
      `input[data-question-id="${reveal}"]`,
    );
    if (!radio) return;
    const reduce = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    radio.closest("label")?.scrollIntoView?.({
      block: "center",
      behavior: reduce ? "auto" : "smooth",
    });
    radio.focus({ preventScroll: true });
    setReveal(null);
  }, [reveal, catalog.data]);

  const narrow = (change: () => void) => {
    change();
    setPage(1);
    setAround(undefined);
  };

  async function pickRandom() {
    if (busy.current) return;
    busy.current = true;
    setRandom("pending");
    setPicked(null);
    try {
      const result =
        await utils.client.companyQuestions.randomQuestion.query(filters);
      if (result.kind === "question" && result.question.mode === mode) {
        onPick({
          id: result.question.id,
          slug: result.question.slug,
          title: result.question.title,
          mode,
        });
        setAround(result.question.id);
        setReveal(result.question.id);
        setPicked(result.question.title);
        setRandom("idle");
      } else setRandom(result.kind === "exhausted" ? "exhausted" : "empty");
    } catch {
      setRandom("failed");
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className="min-w-0 space-y-3" data-practice-question-picker>
      <div className="grid min-w-0 gap-3 sm:grid-cols-3">
        <div className="min-w-0 space-y-1 sm:col-span-3">
          <label htmlFor={`${id}-search`} className="block text-sm font-medium">
            {t("setupFlow.picker.search")}
          </label>
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-pk-ink-muted"
            />
            <input
              id={`${id}-search`}
              type="search"
              dir="auto"
              autoComplete="off"
              maxLength={QUESTION_SEARCH_MAX}
              className={`${pkControlClass} ps-9`}
              placeholder={t("setupFlow.picker.searchPlaceholder")}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              data-practice-question-search
            />
          </div>
        </div>
        <div className="min-w-0">
          <label
            htmlFor={`${id}-difficulty`}
            className="block text-sm font-medium"
          >
            {f("difficulty")}
          </label>
          <PkSelect
            id={`${id}-difficulty`}
            className="mt-1"
            value={difficulty}
            onChange={(event) =>
              narrow(() =>
                setDifficulty(
                  event.target.value as NonNullable<
                    QuestionCatalogFilters["difficulty"]
                  >,
                ),
              )
            }
            data-practice-question-difficulty
          >
            <option value="">{f("any")}</option>
            {DIFFICULTIES.map((value) => (
              <option key={value} value={value}>
                {r(`difficultyLevels.${value}`)}
              </option>
            ))}
          </PkSelect>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor={`${id}-topic`} className="block text-sm font-medium">
            {f("topic")}
          </label>
          <PkSelect
            id={`${id}-topic`}
            className="mt-1"
            value={topic}
            onChange={(event) =>
              narrow(() =>
                setTopic(
                  event.target.value as NonNullable<
                    QuestionCatalogFilters["topic"]
                  >,
                ),
              )
            }
            data-practice-question-topic
          >
            <option value="">{f("any")}</option>
            {topicsForMode(mode).map((value) => (
              <option key={value} value={value}>
                {r(`topics.${value}`)}
              </option>
            ))}
          </PkSelect>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <PkButton
          variant="secondary"
          onClick={() => void pickRandom()}
          disabled={random === "pending"}
          aria-busy={random === "pending"}
          aria-describedby="practice-random-note"
          data-practice-random
        >
          <Shuffle aria-hidden />
          {random === "pending"
            ? t("setupFlow.picker.randomPending")
            : t("setupFlow.picker.random")}
        </PkButton>
        <p id="practice-random-note" className="text-sm text-pk-ink-muted">
          {t("setupFlow.picker.randomNote")}
        </p>
      </div>
      <div aria-live="polite" className="min-h-5 text-sm">
        {random === "exhausted" ? (
          <p>{t("setupFlow.picker.exhausted")}</p>
        ) : random === "empty" ? (
          <p>{t("setupFlow.picker.empty")}</p>
        ) : random === "failed" ? (
          <p className="font-medium text-pk-danger">
            {t("setupFlow.picker.failed")}
          </p>
        ) : picked ? (
          <p data-practice-random-picked>
            {t("setupFlow.picker.picked")}{" "}
            <bdi lang="en" dir="auto" className="font-medium">
              {picked}
            </bdi>
          </p>
        ) : null}
      </div>
      {/* P1-16: the choice shows once. It is normally the checked radio on
          this page; only when the list does not show it (other filters, or
          not loaded) does a single line name it. */}
      {selected && !items.some((item) => item.id === selected.id) ? (
        <p className="text-sm" data-practice-question>
          {t("selectedQuestion")}{" "}
          <bdi lang="en" dir="auto" className="font-medium">
            {selected.title}
          </bdi>
        </p>
      ) : null}
      <p id={`${id}-label`} className="font-medium">
        {t("setupFlow.picker.label", { mode: i(`modes.${mode}`) })}
      </p>
      {catalog.isError ? (
        <div className="space-y-2" role="alert">
          <p className="text-sm">{t("setupFlow.picker.error")}</p>
          <PkButton variant="secondary" onClick={() => void catalog.refetch()}>
            {t("setupFlow.picker.retry")}
          </PkButton>
        </div>
      ) : !catalog.data ? (
        <p role="status" className="text-sm text-pk-ink-muted">
          {t("setupFlow.picker.loading")}
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-pk-ink-muted" role="status">
          {filtered
            ? t("setupFlow.picker.noMatches")
            : t("setupFlow.picker.empty")}
        </p>
      ) : (
        <div
          ref={list}
          role="radiogroup"
          aria-labelledby={`${id}-label`}
          className="divide-y divide-pk-line rounded-pk border border-pk-line"
        >
          {items.map((item) => {
            const license =
              LICENSE_REGISTRY.find((entry) => entry.id === item.license)
                ?.displayName ?? item.license;
            return (
              <PkRadio
                key={item.id}
                name={`${id}-question`}
                data-question-id={item.id}
                className="scroll-my-24 px-3 has-[:checked]:bg-pk-accent-soft"
                checked={selected?.id === item.id}
                onChange={() =>
                  onPick({
                    id: item.id,
                    slug: item.slug,
                    title: item.title,
                    mode,
                  })
                }
                label={
                  <bdi lang="en" dir="auto" className="block break-words">
                    {item.title}
                  </bdi>
                }
                hint={
                  <span className="text-xs">
                    {t("setupFlow.picker.credit", {
                      party: item.attribution.party,
                      license,
                    })}
                  </span>
                }
              />
            );
          })}
        </div>
      )}
      {pageCount > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <PkButton
            variant="secondary"
            disabled={shownPage <= 1}
            onClick={() => {
              setAround(undefined);
              setPage(Math.max(1, shownPage - 1));
            }}
          >
            {t("setupFlow.picker.previous")}
          </PkButton>
          <p className="text-sm" aria-live="polite">
            {t("setupFlow.picker.page", { page: shownPage, pages: pageCount })}
          </p>
          <PkButton
            variant="secondary"
            disabled={shownPage >= pageCount}
            onClick={() => {
              setAround(undefined);
              setPage(Math.min(pageCount, shownPage + 1));
            }}
          >
            {t("setupFlow.picker.next")}
          </PkButton>
        </div>
      ) : null}
    </div>
  );
}
