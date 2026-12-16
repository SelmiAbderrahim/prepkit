"use client";

// Prompt 71 P7.2: the live guide's lazy chunk (ported from Pulsy `components/guide/guide-host.tsx`). `GuideMount`
// loads it on the first request (the launcher, a deep link, a stored run, the palette). It fetches the guide's words
// (`/api/prepkit/guide-words/<locale>`, a static file per locale), joins the runtime to the router and to the member's
// saved preferences (`guide.preferences`, `guide.complete`), and draws the picker.
import { NextIntlClientProvider, useTranslations } from "next-intl";
import type { AbstractIntlMessages } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { Locale } from "@/lib/i18n/config";
import { liveGuidesFor } from "@/lib/prepkit/guide/catalogue";
import { liveGuideCanResume } from "@/lib/prepkit/guide/engine";
import { type LiveGuideId, isLiveGuideId } from "@/lib/prepkit/guide/ids";
import { keepGuideSavedPrefs } from "@/lib/prepkit/guide/launcher-storage";
import {
  type GuideLocation,
  guideLocationOf,
} from "@/lib/prepkit/guide/location";
import { suggestGuides } from "@/lib/prepkit/guide/preconditions";
import {
  readGuidePrefs,
  readGuideStopped,
  readGuideStoppedAddresses,
  writeGuideStopped,
} from "@/lib/prepkit/guide/storage";
import type { LiveGuideTarget } from "@/lib/prepkit/guide/targets";
import { GUIDE_MARKUP } from "@/lib/prepkit/guide/text";
import {
  GUIDE_INDEX_PATH,
  type GuideFeatures,
  guideTopicById,
  guideTopicPath,
  guideTopicsFor,
} from "@/lib/prepkit/guide/topics";
import {
  GUIDE_NAMESPACE,
  type GuideTranslator,
  guideGroupName,
  guideKey,
  guideScreenName,
  guideSearchOptions,
  guideStepKeys,
  guideTopicKeywords,
  guideTopicTitle,
} from "@/lib/prepkit/guide/words";
import { memberApi } from "@/lib/prepkit/member-client";

import { GuidePicker, type GuidePickerRow } from "./guide-picker";
import { type GuideApi, GuideRuntime, type GuideText } from "./guide-runtime";

const words = new Map<string, Promise<AbstractIntlMessages>>();

/** The guide's words for a locale: fetched once per page load, kept for the visit. */
export function loadGuideWords(locale: string): Promise<AbstractIntlMessages> {
  let pending = words.get(locale);
  if (!pending) {
    pending = fetch(`/api/prepkit/guide-words/${locale}`, {
      credentials: "omit",
    }).then((response) => {
      if (!response.ok) throw new Error("guide words");
      return response.json() as Promise<AbstractIntlMessages>;
    });
    pending.catch(() => words.delete(locale));
    words.set(locale, pending);
  }
  return pending;
}

/** Warms the words ahead of the first press: the launcher calls it on pointer-over and focus. */
export function warmGuideWords(locale: string): void {
  void loadGuideWords(locale).catch(() => undefined);
}

/** The palette's "Guides" rows, in the reader's language: loaded with this chunk on the palette's first opening. */
export async function loadGuideSearchRows(
  locale: string,
  features: GuideFeatures,
): Promise<{
  heading: string;
  rows: { id: LiveGuideId; title: string; keywords: string[] }[];
}> {
  const messages = await loadGuideWords(locale);
  const { createTranslator } = await import("next-intl");
  const t = createTranslator({
    locale,
    messages,
    namespace: GUIDE_NAMESPACE as never,
  }) as unknown as GuideTranslator;
  const guides = liveGuidesFor(features);
  return {
    heading: t(guideKey("prepkit.guide.palette.heading")),
    rows: (Object.keys(guides) as LiveGuideId[]).map((id) => ({
      id,
      title: guideTopicTitle(t, id),
      keywords: [...guideTopicKeywords(t, id), ...(guides[id]?.keywords ?? [])],
    })),
  };
}

export interface GuideHostProps {
  userId: string;
  locale: Locale;
  features: GuideFeatures;
}

export default function GuideHost(props: GuideHostProps) {
  const [messages, setMessages] = useState<AbstractIntlMessages | null>(null);
  useEffect(() => {
    let live = true;
    loadGuideWords(props.locale).then(
      (loaded) => {
        if (live) setMessages(loaded);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [props.locale]);
  if (!messages) return null;
  return (
    // The guide's own catalog, apart from the page's: only `prepkit.guide`.
    <NextIntlClientProvider
      locale={props.locale}
      messages={messages}
      timeZone="UTC"
    >
      <GuideHostInner {...props} />
    </NextIntlClientProvider>
  );
}

const OPENER_WORDS: Partial<
  Record<LiveGuideTarget, `prepkit.guide.${string}`>
> = {
  "search.filters-open": "prepkit.guide.openers.searchFilters",
};

function GuideHostInner({ userId, locale, features }: GuideHostProps) {
  const t = useTranslations(GUIDE_NAMESPACE) as unknown as GuideTranslator & {
    markup: (key: string, values: Record<string, unknown>) => string;
  };
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const guides = useMemo(() => liveGuidesFor(features), [features]);
  const [completed, setCompleted] = useState<readonly LiveGuideId[]>(
    () => readGuidePrefs(userId).completed,
  );

  // The member's saved list: Done in the picker comes from the server only.
  useEffect(() => {
    let live = true;
    memberApi()
      .guide.preferences.query()
      .then(
        (saved) => {
          if (!live) return;
          keepGuideSavedPrefs(
            userId,
            saved.guideLauncher,
            saved.guidesCompleted,
          );
          setCompleted(saved.guidesCompleted);
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [userId]);

  const location = useMemo<GuideLocation>(
    () => guideLocationOf(pathname, search),
    [pathname, search],
  );

  const text = useMemo<GuideText>(
    () => ({
      title: (id) => guideTopicTitle(t, id),
      result: (id) => {
        const key = `topics.${id}.result`;
        return t.has(key) ? t.markup(key, GUIDE_MARKUP) : null;
      },
      step: (id, step) => {
        const keys = guideStepKeys(t, id, step);
        return {
          title: t(keys.title),
          text: t.markup(keys.text, GUIDE_MARKUP),
        };
      },
      screen: (route) => guideScreenName(t, route),
      opener: (target) => {
        const key = OPENER_WORDS[target];
        return key ? t(guideKey(key)) : null;
      },
    }),
    [t],
  );

  const go = useCallback(
    (to: string) => router.push(`/${locale}${to === "/" ? "" : to}`),
    [router, locale],
  );

  const onCompleted = useCallback(
    (id: LiveGuideId) => {
      setCompleted((current) =>
        current.includes(id) ? current : [...current, id],
      );
      memberApi()
        .guide.complete.mutate(id)
        .then(
          (saved) => {
            keepGuideSavedPrefs(
              userId,
              saved.guideLauncher,
              saved.guidesCompleted,
            );
            setCompleted(saved.guidesCompleted);
          },
          () => undefined,
        );
    },
    [userId],
  );

  const searchOptions = useMemo(() => guideSearchOptions(t), [t]);
  const completedKey = completed.join(",");
  // A guide the member finished keeps no stored "in progress" place.
  useEffect(() => {
    const stopped = readGuideStopped(userId);
    for (const id of completedKey ? completedKey.split(",") : [])
      if (isLiveGuideId(id) && stopped[id] !== undefined)
        writeGuideStopped(userId, id, null);
  }, [completedKey, userId]);

  const picker = useCallback(
    (api: GuideApi) => {
      const stopped = readGuideStopped(userId);
      const rows: GuidePickerRow[] = [];
      for (const id of Object.keys(guides) as LiveGuideId[]) {
        const guide = guides[id];
        const topic = guideTopicById(id, features);
        if (!guide || !topic) continue;
        const at = stopped[id];
        const done = completed.includes(id);
        rows.push({
          id,
          title: guideTopicTitle(t, id),
          keywords: [...guideTopicKeywords(t, id), ...guide.keywords],
          group: topic.group,
          groupName: guideGroupName(t, topic.group),
          steps: guide.steps.length,
          resumeAt:
            done || at === undefined || at >= guide.steps.length ? null : at,
          resumable:
            at !== undefined &&
            at < guide.steps.length &&
            liveGuideCanResume(
              guide,
              at,
              readGuideStoppedAddresses(userId, id),
            ),
          done,
        });
      }
      const order = new Map(
        guideTopicsFor(features).map((topic, index) => [topic.id, index]),
      );
      rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      return (
        <GuidePicker
          rows={rows}
          suggested={suggestGuides(
            { features },
            guides,
            completed,
            location.pathname,
          )}
          onStart={(id, options) =>
            api.startGuide(id, {
              source: options.source,
              fromStep: options.fromStep,
            })
          }
          onClose={api.closePicker}
          readAllHref={`/${locale}${GUIDE_INDEX_PATH}`}
          search={searchOptions}
        />
      );
    },
    [
      userId,
      guides,
      features,
      t,
      completed,
      location.pathname,
      locale,
      searchOptions,
    ],
  );

  return (
    <GuideRuntime
      guides={guides}
      text={text}
      userId={userId}
      location={location}
      navigate={go}
      fullGuideHref={(id) => `/${locale}${guideTopicPath(id)}`}
      completed={completed}
      onCompleted={onCompleted}
      picker={picker}
    />
  );
}
