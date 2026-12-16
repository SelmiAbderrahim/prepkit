"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import { PREPKIT_STORAGE_PREFIX } from "@/lib/prepkit/anonymous-state";
import {
  emptyGuestState,
  guestItemCount,
  guestMergeRequestId,
} from "@/lib/prepkit/guest-state";
import {
  classifyActionError,
  isOffline,
} from "@/lib/prepkit/member-action-errors";
import { trpc } from "@/lib/trpc/client";

import {
  ActionMessage,
  type ActionNotice,
  useStateText,
} from "./action-message";
import { useGuestState, useMemberMode } from "./use-member";

const DISMISS_KEY = `${PREPKIT_STORAGE_PREFIX}guestSync.dismissed`;

/**
 * After sign-in, offers once to add favorites and progress saved on this
 * device to the account. The payload hash is the idempotency key, so a
 * double click or second tab cannot add anything twice. Local data is
 * cleared only after the server accepts it; a free-limit refusal keeps it.
 */
export function GuestSyncOffer() {
  const t = useTranslations("prepkit.detail.actions.sync");
  const stateText = useStateText();
  const mode = useMemberMode();
  const [guest, writeGuest] = useGuestState();
  const [dismissed, setDismissed] = useState(true);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const utils = trpc.useUtils();
  const merge = trpc.roadmaps.mergeGuestState.useMutation();

  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  if (mode !== "member") return null;
  if (guest.kind === "unsupported" && !dismissed)
    return (
      <p role="status" className="text-sm text-pk-ink-muted">
        {t("unsupported")}
      </p>
    );
  const count = guest.kind === "ready" ? guestItemCount(guest.state) : 0;
  if (notice?.tone === "ok") return <ActionMessage notice={notice} />;
  if (guest.kind !== "ready" || count === 0 || dismissed) return null;
  const state = guest.state;

  function send() {
    if (isOffline()) {
      setNotice({
        tone: "error",
        kind: "offline",
        text: stateText("offline", ""),
      });
      return;
    }
    setNotice(null);
    merge.mutate(
      { requestId: guestMergeRequestId(state), state },
      {
        onSuccess: () => {
          writeGuest(emptyGuestState());
          // A favorite or progress read that began before the merge can
          // still be in flight. React Query would reuse it and keep its
          // pre-merge answer, so the item just added would show as unsaved.
          // Drop those reads first, then refetch.
          void Promise.all([
            utils.roadmaps.favoriteState.cancel(),
            utils.roadmaps.progress.cancel(),
          ]).then(() => utils.roadmaps.invalidate());
          setNotice({ tone: "ok", text: t("done") });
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

  function dismiss() {
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Hidden for this render only when storage is blocked.
    }
    setDismissed(true);
  }

  return (
    <section
      aria-label={t("title")}
      className="flex flex-col gap-2 rounded-pk-lg border border-pk-info/30 bg-pk-info-soft p-4 text-sm text-pk-ink"
    >
      <p className="font-semibold">{t("title")}</p>
      <p>{t("body", { count })}</p>
      <div className="flex flex-wrap items-center gap-3">
        <PkButton
          type="button"
          onClick={send}
          aria-busy={merge.isPending}
          disabled={merge.isPending}
        >
          {merge.isPending ? t("pending") : t("action")}
        </PkButton>
        <PkButton type="button" variant="ghost" onClick={dismiss}>
          {t("dismiss")}
        </PkButton>
      </div>
      <ActionMessage notice={notice} onRetry={send} />
    </section>
  );
}
