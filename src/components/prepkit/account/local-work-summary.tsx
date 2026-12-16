"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import {
  type AnonymousStateKind,
  listAnonymousState,
} from "@/lib/prepkit/anonymous-state";

/**
 * Tells a member which unfinished work is still kept on this device before
 * they sign in again. Renders nothing when there is none.
 */
export function LocalWorkSummary() {
  const t = useTranslations("prepkit.account.localWork");
  const [kinds, setKinds] = React.useState<AnonymousStateKind[]>([]);
  React.useEffect(() => setKinds(listAnonymousState()), []);
  if (kinds.length === 0) return null;
  return (
    <div className="rounded-pk border border-pk-info/30 bg-pk-info-soft p-3 text-sm text-pk-ink">
      <p className="font-semibold">{t("title")}</p>
      <ul className="mt-1 list-disc ps-5">
        {kinds.map((kind) => (
          <li key={kind}>{t(`kinds.${kind}`)}</li>
        ))}
      </ul>
    </div>
  );
}
