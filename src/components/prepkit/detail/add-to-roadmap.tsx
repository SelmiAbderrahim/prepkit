"use client";

import { ListPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import { pkControlClass } from "@/components/prepkit/field";
import type { Locale } from "@/lib/i18n/config";
import {
  classifyActionError,
  isOffline,
} from "@/lib/prepkit/member-action-errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import {
  ActionMessage,
  type ActionNotice,
  useStateText,
} from "./action-message";
import { useMemberMode, useSignInHref } from "./use-member";

export type AddToRoadmapOption = { id: string; title: string; href: string };

/**
 * Prompt 61 P3.12: a member adds this listing to one of their roadmaps as
 * their own extra resource. The curated, ordered roadmap never changes, and
 * the addition does not count toward the free tracked-step limit. Guests
 * are asked to sign in and come back to this page.
 */
export function AddToRoadmap({
  locale,
  listingId,
  title,
  roadmaps,
}: {
  locale: Locale;
  listingId: string;
  title: string;
  roadmaps: AddToRoadmapOption[];
}) {
  const t = useTranslations("prepkit.detail.actions.addToRoadmap");
  const tState = useTranslations("prepkit.detail.actions.states");
  const stateText = useStateText();
  const mode = useMemberMode();
  const signInHref = useSignInHref(locale);
  const selectId = useId();
  const [roadmapId, setRoadmapId] = useState("");
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  const utils = trpc.useUtils();
  const added = trpc.roadmaps.memberListings.useQuery(
    { listingId },
    { enabled: mode === "member", retry: false },
  );
  const mutation = trpc.roadmaps.setMemberListing.useMutation();
  if (!roadmaps.length) return null;
  const addedIds = new Set(added.data?.items.map((item) => item.roadmapId));
  const choices = roadmaps.filter((roadmap) => !addedIds.has(roadmap.id));

  function save(target: string, next: boolean) {
    if (isOffline()) {
      setNotice({ tone: "error", kind: "offline", text: tState("offline") });
      return;
    }
    setNotice(null);
    mutation.mutate(
      { roadmapId: target, listingId, added: next },
      {
        onSuccess: () => {
          const name =
            roadmaps.find((roadmap) => roadmap.id === target)?.title ?? "";
          setNotice({
            tone: "ok",
            text: next ? t("added", { roadmap: name }) : t("removed"),
          });
          if (next) setRoadmapId("");
          void utils.roadmaps.memberListings.invalidate();
        },
        onError: (error) => {
          const kind = classifyActionError(error);
          setNotice({
            tone: "error",
            kind,
            text: stateText(kind, t("failed")),
          });
        },
      },
    );
  }

  return (
    <section
      aria-labelledby={`${selectId}-title`}
      className="flex max-w-pk-prose flex-col gap-2 rounded-pk-lg border border-pk-line p-4"
      data-add-to-roadmap
    >
      <h2
        id={`${selectId}-title`}
        className="flex items-center gap-2 text-base font-semibold"
      >
        <ListPlus aria-hidden className="size-4" />
        {t("title")}
      </h2>
      <p className="text-sm text-pk-ink-muted">{t("help")}</p>
      {mode === "member" ? (
        <>
          {added.data?.items.length ? (
            <ul className="flex flex-col gap-1 text-sm">
              {added.data.items.map((item) => {
                const roadmap = roadmaps.find(
                  (option) => option.id === item.roadmapId,
                );
                return (
                  <li
                    key={item.roadmapId}
                    className="flex flex-wrap items-center gap-x-3"
                  >
                    <span>
                      {t("onRoadmap")}{" "}
                      {roadmap ? (
                        <a
                          href={`/${locale}${roadmap.href}`}
                          className="font-medium text-pk-accent-text underline underline-offset-4"
                        >
                          {item.roadmapTitle}
                        </a>
                      ) : (
                        <span>{item.roadmapTitle}</span>
                      )}
                    </span>
                    <PkButton
                      variant="ghost"
                      disabled={mutation.isPending}
                      onClick={() => save(item.roadmapId, false)}
                    >
                      {t("remove")}
                      <span className="sr-only">: {item.roadmapTitle}</span>
                    </PkButton>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {choices.length ? (
            <div className="flex flex-wrap items-end gap-2">
              <label htmlFor={selectId} className="flex flex-col gap-1 text-sm">
                {t("choose")}
                <select
                  id={selectId}
                  value={roadmapId}
                  onChange={(event) => setRoadmapId(event.target.value)}
                  className={cn(pkControlClass, "min-w-48")}
                >
                  <option value="">{t("placeholder")}</option>
                  {choices.map((roadmap) => (
                    <option key={roadmap.id} value={roadmap.id}>
                      {roadmap.title}
                    </option>
                  ))}
                </select>
              </label>
              <PkButton
                // Prompt 70 P2-2: the same outlined action as "Save roadmap".
                variant="outline"
                disabled={!roadmapId || mutation.isPending}
                aria-describedby={!roadmapId ? `${selectId}-why` : undefined}
                onClick={() => save(roadmapId, true)}
              >
                {t("add")}
                <span className="sr-only" lang="en" dir="auto">
                  : {title}
                </span>
              </PkButton>
              {!roadmapId ? (
                <span id={`${selectId}-why`} className="sr-only">
                  {t("chooseFirst")}
                </span>
              ) : null}
            </div>
          ) : null}
          <ActionMessage
            notice={notice}
            signInHref={signInHref}
            onRetry={() => (roadmapId ? save(roadmapId, true) : undefined)}
          />
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <PkButton
            variant="outline"
            className="self-start"
            disabled={mode === "loading"}
            onClick={() => setAskSignIn(true)}
          >
            {t("add")}
          </PkButton>
          {askSignIn ? (
            <p role="status" className="text-sm text-pk-ink">
              {t("signIn")}{" "}
              <a
                href={signInHref}
                className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
              >
                {tState("signInAction")}
              </a>
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
