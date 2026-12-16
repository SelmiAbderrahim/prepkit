"use client";

import { Bookmark, BookmarkCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { UNDO_MS } from "@/lib/prepkit/undo";

import { PkButton } from "@/components/prepkit/button";
import type { Locale } from "@/lib/i18n/config";
import { isGuestFavorite, withGuestFavorite } from "@/lib/prepkit/guest-state";
import { guideDid, guideTarget } from "@/lib/prepkit/guide/entry";
import {
  classifyActionError,
  isOffline,
} from "@/lib/prepkit/member-action-errors";
import type { FavoriteTargetType } from "@/lib/prepkit/roadmaps";
import { trpc } from "@/lib/trpc/client";

import {
  ActionMessage,
  type ActionNotice,
  useStateText,
} from "./action-message";
import { useGuestState, useMemberMode, useSignInHref } from "./use-member";

/**
 * Save toggle for one public item. Guests save on this device (offered for
 * sync after sign-in); members save through `roadmaps.toggleFavorite` with
 * an optimistic update that rolls back on any failure. Favorites are
 * unlimited on every plan.
 */
export function FavoriteToggle({
  locale,
  targetType,
  targetId,
  title,
  compact = false,
  labels,
  variant = "secondary",
}: {
  locale: Locale;
  targetType: FavoriteTargetType;
  targetId: string;
  title: string;
  compact?: boolean;
  /** Prompt 66: e.g. "Save roadmap" / "Saved" on the roadmap hero. */
  labels?: { save: string; saved: string };
  /** Unsaved look; saved is always the primary (filled) look. */
  variant?: "secondary" | "outline";
}) {
  const t = useTranslations("prepkit.detail.actions.favorite");
  const tState = useTranslations("prepkit.detail.actions.states");
  const stateText = useStateText();
  const mode = useMemberMode();
  const signInHref = useSignInHref(locale);
  const [guest, writeGuest] = useGuestState();
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  // Prompt 70 P2-3: an unsave offers Undo for five seconds.
  const [undoable, setUndoable] = useState(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );
  function offerUndo(open: boolean) {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    setUndoable(open);
    if (open) undoTimer.current = setTimeout(() => setUndoable(false), UNDO_MS);
  }
  const utils = trpc.useUtils();
  const status = trpc.roadmaps.favoriteState.useQuery(
    { targetType, targetId },
    { enabled: mode === "member", retry: false },
  );
  const mutation = trpc.roadmaps.toggleFavorite.useMutation();

  const saved =
    mode === "member"
      ? (optimistic ?? status.data?.favorite ?? false)
      : guest.kind === "ready" &&
        isGuestFavorite(guest.state, targetType, targetId);
  const checking =
    mode === "loading" || (mode === "member" && status.isPending);

  function saveMember(next: boolean) {
    if (isOffline()) {
      setNotice({
        tone: "error",
        kind: "offline",
        text: stateText("offline", ""),
      });
      return;
    }
    setOptimistic(next);
    setNotice(null);
    // Same guard as the upvote button: drop any read of the saved state
    // that is still in flight, so a stale answer cannot overwrite this write.
    void utils.roadmaps.favoriteState.cancel({ targetType, targetId });
    mutation.mutate(
      { targetType, targetId, favorite: next },
      {
        onSuccess: (result) => {
          void utils.roadmaps.favoriteState.cancel({ targetType, targetId });
          utils.roadmaps.favoriteState.setData(
            { targetType, targetId },
            { favorite: result.favorite },
          );
          setOptimistic(null);
          setNotice({ tone: "ok", text: next ? t("account") : "" });
          offerUndo(!next);
          if (next) {
            // Prompt 71 P7.3: the server saved it; a running guide moves on.
            guideDid("favorite-saved");
          }
        },
        onError: (error) => {
          setOptimistic(null);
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

  const busy = checking || mutation.isPending;

  function toggle(force?: boolean) {
    if (busy) return;
    const next = force ?? !saved;
    if (next) offerUndo(false);
    if (mode === "member") {
      saveMember(next);
      return;
    }
    if (guest.kind !== "ready") {
      setNotice({ tone: "error", kind: "retry", text: t("failed") });
      return;
    }
    const ok = writeGuest(
      withGuestFavorite(guest.state, targetType, targetId, next),
    );
    setNotice(
      ok
        ? { tone: "ok", text: next ? t("local") : "" }
        : { tone: "error", kind: "retry", text: t("failed") },
    );
    if (ok) offerUndo(!next);
  }

  return (
    <div className={compact ? "flex flex-col" : "flex flex-col gap-1"}>
      <PkButton
        type="button"
        variant={saved ? "primary" : variant}
        size={compact ? "icon" : "md"}
        className={
          compact
            ? "group motion-safe:active:scale-90 motion-safe:transition-transform"
            : undefined
        }
        aria-pressed={saved}
        aria-busy={busy}
        // Not `disabled`: a disabled button drops keyboard focus mid-save
        // (WCAG 2.4.3). The click is ignored while busy instead.
        aria-disabled={busy || undefined}
        onClick={() => toggle()}
        {...(!compact && targetType === "listing" && mode === "member"
          ? saved
            ? guideTarget("listing.saved")
            : guideTarget("listing.save")
          : {})}
      >
        {saved ? (
          <BookmarkCheck
            aria-hidden
            className={
              compact
                ? "motion-safe:group-hover:scale-110 motion-safe:transition-transform"
                : undefined
            }
          />
        ) : (
          <Bookmark
            aria-hidden
            className={
              compact
                ? "motion-safe:group-hover:scale-110 motion-safe:transition-transform"
                : undefined
            }
          />
        )}
        <span className={compact ? "sr-only" : undefined}>
          {saved ? (labels?.saved ?? t("saved")) : (labels?.save ?? t("save"))}
        </span>
        <span className="sr-only" lang="en" dir="auto">
          {" "}
          {title}
        </span>
      </PkButton>
      {/* Prompt 70 P2-3: the same confirmation for unsaving as for saving,
          with Undo (an ordinary, idempotent re-save) for five seconds. The
          text is announced by the polite status below. */}
      {undoable ? (
        <p
          className="flex flex-wrap items-center gap-x-2 text-sm text-pk-ink"
          data-favorite-undo
        >
          <span aria-hidden>{t("removed")}</span>
          <button
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
            onClick={() => toggle(true)}
          >
            {t("undo")}
            <span className="sr-only" lang="en" dir="auto">
              {" "}
              {title}
            </span>
          </button>
        </p>
      ) : null}
      {/* P3.11: the button keeps its Save/Saved name; loading is a separate
          transient status, never part of the action's name. */}
      <span aria-live="polite" className="sr-only" data-favorite-status>
        {checking ? t("checking") : undoable ? t("removed") : ""}
      </span>
      {status.isError && !notice ? (
        <ActionMessage
          notice={{
            tone: "error",
            kind: classifyActionError(status.error),
            text: stateText(
              classifyActionError(status.error),
              tState("loadFailed"),
            ),
          }}
          signInHref={signInHref}
          onRetry={() => void status.refetch()}
        />
      ) : (
        <ActionMessage
          notice={notice}
          signInHref={signInHref}
          onRetry={() => saveMember(!saved)}
          // A compact (card) toggle reserves no empty line under the icon.
          className={compact ? "min-h-0" : undefined}
        />
      )}
    </div>
  );
}
