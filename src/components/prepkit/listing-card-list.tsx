"use client";

import type { ReactNode } from "react";

import type { Locale } from "@/lib/i18n/config";

import {
  type ListingCardLabels,
  type ListingCardModel,
  ListingCardView,
} from "./listing-card-view";

/**
 * Prompt 70 P1-1 (budget): a results page's card grid. The server builds
 * each card's localized model (`listingCardModel`) and this leaf renders
 * the shared markup, so the flight payload carries the models and the
 * labels once instead of one element tree per card. Server HTML is
 * unchanged; a share-alike notice stays a server element (`notices`).
 */
export function ListingCardList({
  locale,
  models,
  labels,
  notices,
}: {
  locale: Locale;
  models: ListingCardModel[];
  labels: ListingCardLabels;
  /** Server-rendered notices by card `titleId` (share-alike only). */
  notices?: Record<string, ReactNode>;
}) {
  return (
    <>
      {labels.opensOriginalId ? (
        <span id={labels.opensOriginalId} hidden>
          {labels.opensOriginal}
        </span>
      ) : null}
      <ul className="grid gap-4 md:grid-cols-2">
        {models.map((model) => (
          <li key={model.titleId} className="flex min-w-0">
            <ListingCardView
              locale={locale}
              model={model}
              labels={labels}
              className="w-full"
              slots={{ notice: notices?.[model.titleId] }}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
