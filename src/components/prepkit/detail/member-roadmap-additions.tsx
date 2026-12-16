"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import type { Locale } from "@/lib/i18n/config";
import { trpc } from "@/lib/trpc/client";

import { useMemberMode } from "./use-member";

/**
 * Prompt 61 P3.12: the member's own resources on this roadmap, below the
 * curated steps and clearly separate from them. Guests see nothing.
 */
export function MemberRoadmapAdditions({
  locale,
  roadmapId,
}: {
  locale: Locale;
  roadmapId: string;
}) {
  const t = useTranslations("prepkit.detail.actions.addToRoadmap");
  const mode = useMemberMode();
  const [removed, setRemoved] = useState("");
  const utils = trpc.useUtils();
  const list = trpc.roadmaps.memberListings.useQuery(
    { roadmapId },
    { enabled: mode === "member", retry: false },
  );
  const mutation = trpc.roadmaps.setMemberListing.useMutation();
  const items = list.data?.items ?? [];
  if (mode !== "member" || (!items.length && !removed)) return null;
  return (
    <section
      aria-labelledby={`member-additions-${roadmapId}`}
      className="mt-5 border-t border-pk-line pt-4"
      data-member-roadmap-additions
    >
      <h3
        id={`member-additions-${roadmapId}`}
        className="text-base font-semibold text-pk-ink"
      >
        {t("yourResources")}
      </h3>
      <p className="text-sm text-pk-ink-muted">{t("yourResourcesHelp")}</p>
      <ul className="mt-2 flex flex-col gap-1">
        {items.map((item) => (
          <li
            key={item.listingId}
            className="flex flex-wrap items-center justify-between gap-x-3"
          >
            {item.available ? (
              <a
                href={`/${locale}/listings/${item.listingSlug}`}
                lang="en"
                dir="auto"
                className="inline-flex min-h-11 items-center text-sm font-medium text-pk-accent-text underline underline-offset-4"
              >
                {item.listingTitle}
              </a>
            ) : (
              <span className="text-sm text-pk-ink-muted">
                <span lang="en" dir="auto">
                  {item.listingTitle}
                </span>{" "}
                ({t("unavailable")})
              </span>
            )}
            <PkButton
              variant="ghost"
              disabled={mutation.isPending}
              onClick={() =>
                mutation.mutate(
                  { roadmapId, listingId: item.listingId, added: false },
                  {
                    onSuccess: () => {
                      setRemoved(t("removed"));
                      void utils.roadmaps.memberListings.invalidate();
                    },
                  },
                )
              }
            >
              {t("remove")}
              <span className="sr-only" lang="en" dir="auto">
                : {item.listingTitle}
              </span>
            </PkButton>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="text-sm text-pk-ink-muted">
        {removed}
      </p>
    </section>
  );
}
