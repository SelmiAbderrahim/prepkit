"use client";

import { PkTooltip } from "@/components/prepkit/tooltip";
import { INTERVIEW_PROVIDER_REGISTRY } from "@/lib/prepkit/interview";
import { Check, Info } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * P2.7 / prompt 62 P1-11: OpenRouter is the only usable provider, so it is
 * the only one shown, followed by a muted "More providers coming soon"
 * line whose SF.3 tooltip names the registered but unavailable transports.
 * Nothing here enables a transport or a proxy.
 */
export function ProviderPicker({ locale }: { locale: string }) {
  const t = useTranslations("prepkit.practice");
  const p = useTranslations("prepkit.practice.providerPicker");
  const providers = Object.entries(INTERVIEW_PROVIDER_REGISTRY);
  const available = providers.filter(([, provider]) => provider.available);
  const upcoming = providers
    .filter(([, provider]) => !provider.available)
    .map(([name]) => t(`providers.${name}`));
  return (
    <div className="min-w-0 space-y-2" data-practice-provider>
      <p id="practice-provider-label" className="font-medium">
        {t("provider")}
      </p>
      <ul aria-labelledby="practice-provider-label" className="grid gap-2">
        {available.map(([name]) => (
          <li
            key={name}
            data-practice-provider-current={name}
            className="flex min-h-14 items-center justify-between gap-2 rounded-pk-lg border border-pk-accent bg-pk-accent-soft px-4 py-3"
          >
            <span className="min-w-0">
              <bdi dir="ltr" className="block font-medium">
                {t(`providers.${name}`)}
              </bdi>
              <span className="text-xs text-pk-ink-muted">
                {p("available")}
              </span>
            </span>
            <span
              aria-hidden
              className="flex size-5 shrink-0 items-center justify-center rounded-full bg-pk-accent text-pk-accent-ink"
            >
              <Check className="size-3.5" strokeWidth={3} />
            </span>
          </li>
        ))}
      </ul>
      {upcoming.length ? (
        <PkTooltip
          side="bottom"
          // Anchored at the inline start, so it never leaves a phone screen.
          className="start-0 translate-x-0 rtl:translate-x-0"
          content={p("moreHelp", {
            providers: new Intl.ListFormat(locale, {
              type: "conjunction",
            }).format(upcoming),
          })}
        >
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-pk px-1 text-sm text-pk-ink-muted hover:text-pk-ink"
            data-practice-provider-more
          >
            <Info aria-hidden className="size-4 shrink-0" />
            {p("comingSoonMore")}
          </button>
        </PkTooltip>
      ) : null}
    </div>
  );
}
