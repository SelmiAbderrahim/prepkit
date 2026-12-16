import { getTranslations } from "next-intl/server";
import Link from "next/link";

import { JsonLd } from "@/components/seo/json-ld";
import { type Locale, prefixLocale } from "@/lib/i18n/config";
import {
  DIRECTORY_GUARD,
  type DirectoryFamily,
} from "@/lib/prepkit/directory-pages";
import { PATH_PICKER_PATH } from "@/lib/prepkit/path-picker";
import { faqJsonLd } from "@/lib/seo/jsonld";

/**
 * Content-depth program (2026-12-10): the shared "How these guides are
 * built" note and the per-family FAQ under every guide hub (`/best`,
 * `/roadmaps`, `/topics`, `/companies`, `/languages`). Server-rendered with
 * no client JavaScript. Thresholds in the FAQ answers come from
 * `DIRECTORY_GUARD`, the same values the runtime thin-page guard enforces,
 * so the copy cannot drift from the rule. The FAQ and its FAQPage JSON-LD
 * render only when the hub has published pages.
 */
export const HUB_FAQ_IDS: Record<DirectoryFamily, readonly string[]> = {
  best: ["contents", "publishing", "payment"],
  role: ["contents", "publishing", "progress"],
  topic: ["contents", "publishing", "sources"],
  company: ["contents", "publishing", "current"],
  language: ["contents", "publishing", "missing"],
};

export const HOW_BUILT_IDS = [
  "reviewed",
  "original",
  "attribution",
  "noPaid",
] as const;

/** ICU arguments for the FAQ answers, read from the publication guard. */
export function hubGuardValues(family: DirectoryFamily) {
  return {
    listings: DIRECTORY_GUARD.minimumListings[family],
    questions: DIRECTORY_GUARD.minimumQuestions[family],
    publishers: DIRECTORY_GUARD.bestPublishers,
    types: DIRECTORY_GUARD.bestListingTypes,
    nodes: DIRECTORY_GUARD.roleRoadmapNodes,
  };
}

export async function HubGuide({
  locale,
  family,
  showFaq,
}: {
  locale: Locale;
  family: DirectoryFamily;
  /** False for an empty hub: no FAQ and no FAQPage structured data. */
  showFaq: boolean;
}) {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.directory.hubs",
  });
  const values = hubGuardValues(family);
  const faqs = showFaq
    ? HUB_FAQ_IDS[family].map((id) => ({
        id,
        question: t(`${family}.faq.${id}.question`),
        answer: t(`${family}.faq.${id}.answer`, values),
      }))
    : [];
  // Prompt 68: the role hub guide points at the path picker.
  const pathPicker = await getTranslations({
    locale,
    namespace: "prepkit.pathPicker",
  });
  const showPathPicker = family === "role" && showFaq;
  return (
    <>
      {showPathPicker ? (
        <p
          className="max-w-pk-prose text-sm text-pk-ink-muted"
          data-hub-path-picker
        >
          {pathPicker("entryTitle")}{" "}
          <Link
            prefetch={false}
            href={prefixLocale(PATH_PICKER_PATH, locale)}
            className="inline-flex min-h-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
          >
            {pathPicker("entryLink")}
          </Link>
        </p>
      ) : null}
      <section
        aria-labelledby="pk-hub-how-built"
        className="max-w-pk-prose space-y-2 rounded-pk-lg border border-pk-line bg-pk-surface p-4"
      >
        <h2 id="pk-hub-how-built" className="text-base font-semibold">
          {t("howBuilt.title")}
        </h2>
        <ul className="ms-5 list-disc space-y-1 text-sm text-pk-ink-muted">
          {HOW_BUILT_IDS.map((id) => (
            <li key={id}>{t(`howBuilt.${id}`)}</li>
          ))}
        </ul>
      </section>
      {faqs.length ? (
        <section aria-labelledby="pk-hub-faq" className="max-w-pk-prose">
          <JsonLd
            data={faqJsonLd(
              faqs.map(({ question, answer }) => ({ question, answer })),
            )}
          />
          <h2 id="pk-hub-faq" className="text-lg font-semibold">
            {t("faqTitle")}
          </h2>
          <dl className="mt-3 space-y-4">
            {faqs.map((faq) => (
              <div key={faq.id} className="space-y-1">
                <dt className="font-medium text-pk-ink">{faq.question}</dt>
                <dd className="text-sm text-pk-ink-muted">{faq.answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </>
  );
}
