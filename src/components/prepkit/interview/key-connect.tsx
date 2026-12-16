"use client";

import { PkDisclosure } from "@/components/prepkit/choice";
import { ExternalAnchor } from "@/components/prepkit/external-link";
import {
  OPENROUTER_KEYS_URL,
  OPENROUTER_PRIVACY_URL,
} from "@/lib/prepkit/interview";
import { LockKeyhole } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

/**
 * P1-12: the official key page, beside the key field's label. It opens in
 * a new tab and carries no key or PrepKit data.
 */
export function OpenRouterKeyLink() {
  const t = useTranslations("prepkit.practice.keyConnect");
  return (
    <ExternalAnchor
      href={OPENROUTER_KEYS_URL}
      newTabLabel={t("newTab")}
      className="min-h-11 text-sm font-medium text-pk-accent-text underline underline-offset-4 hover:no-underline"
      data-practice-key-link
    >
      {t("getKey")}
    </ExternalAnchor>
  );
}

/**
 * P2.9: key-free context around the credential leaf. The key itself is only
 * handled inside `InterviewKeyEntry` in `interview-browser.ts`.
 */
export function KeyConnect({ children }: { children: ReactNode }) {
  const t = useTranslations("prepkit.practice.keyConnect");
  const practice = useTranslations("prepkit.practice");
  return (
    <section
      aria-labelledby="practice-key-connect-title"
      className="space-y-3"
      data-practice-key-connect
    >
      <h4 id="practice-key-connect-title" className="font-semibold">
        {t("title")}
      </h4>
      <p className="flex items-start gap-2 text-sm text-pk-ink-muted">
        <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{t("trust")}</span>
      </p>
      {children}
      {/* BYOK rule: charges and retention terms stay visible whenever the
          key is requested (the key link sits beside the field); only the
          longer help text folds. */}
      <p className="text-sm text-pk-ink-muted">{t("charges")}</p>
      <p className="text-sm">
        <ExternalAnchor
          href={OPENROUTER_PRIVACY_URL}
          newTabLabel={t("newTab")}
          className="min-h-11 underline underline-offset-4 hover:no-underline"
        >
          {t("retention")}
        </ExternalAnchor>
      </p>
      <PkDisclosure summary={t("details")}>
        <p>{practice("keyHelp")}</p>
      </PkDisclosure>
    </section>
  );
}
