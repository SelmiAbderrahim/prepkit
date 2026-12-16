"use client";

import { ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import type { Locale } from "@/lib/i18n/config";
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
import { useMemberMode, useSignInHref } from "./use-member";

/**
 * Listing upvote. Anyone can read the count; voting asks for sign-in only
 * when a guest presses the button. Members vote through `listings.setUpvote`
 * with an explicit desired state and an optimistic count that rolls back.
 */
export function UpvoteButton({
  locale,
  listingId,
  title,
  initialCount,
  initialCountLabel,
}: {
  locale: Locale;
  listingId: string;
  title: string;
  initialCount: number;
  initialCountLabel?: string;
}) {
  const t = useTranslations("prepkit.detail.actions.upvote");
  const tState = useTranslations("prepkit.detail.actions.states");
  const stateText = useStateText();
  const mode = useMemberMode();
  const signInHref = useSignInHref(locale);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  // P3.11: a polite, transient status for the vote; the count beside the
  // button is the authoritative server value once it answers.
  const [announcement, setAnnouncement] = useState("");
  const [optimistic, setOptimistic] = useState<{
    upvoted: boolean;
    upvotes: number;
  } | null>(null);
  const utils = trpc.useUtils();
  const status = trpc.listings.upvoteState.useQuery(
    { listingId },
    { enabled: mode === "member", retry: false },
  );
  const mutation = trpc.listings.setUpvote.useMutation();

  // Prompt 33 renders this client leaf inside an Arabic SSR page. Node and
  // WebKit use different ICU glyphs for Arabic plural numbers, so preserve
  // the server-produced label for the hydration pass and localize subsequent
  // live counts in the browser.
  useEffect(() => setHydrated(true), []);

  const current = optimistic ??
    status.data ?? { upvoted: false, upvotes: initialCount };

  function vote(next: boolean) {
    if (isOffline()) {
      setNotice({ tone: "error", kind: "offline", text: tState("offline") });
      return;
    }
    const base = status.data ?? current;
    setOptimistic({
      upvoted: next,
      upvotes: Math.max(
        0,
        base.upvotes + (next === base.upvoted ? 0 : next ? 1 : -1),
      ),
    });
    setNotice(null);
    setAnnouncement(t("saving"));
    // A read of the vote that is still in flight (the automatic refetch on
    // reconnect or window focus) was answered before this write. Cancel it
    // now and again before storing the result, or its stale answer lands
    // last and shows the old vote.
    void utils.listings.upvoteState.cancel({ listingId });
    mutation.mutate(
      { listingId, upvoted: next },
      {
        onSuccess: (result) => {
          void utils.listings.upvoteState.cancel({ listingId });
          utils.listings.upvoteState.setData({ listingId }, result);
          setOptimistic(null);
          setAnnouncement(result.upvoted ? t("saved") : t("removed"));
        },
        onError: (error) => {
          setOptimistic(null);
          setAnnouncement("");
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

  const busy = mode === "loading" || mutation.isPending;

  function press() {
    if (busy) return;
    if (mode === "member") vote(!current.upvoted);
    else setAskSignIn(true);
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-3">
        <PkButton
          type="button"
          variant={current.upvoted ? "primary" : "secondary"}
          aria-pressed={mode === "member" ? current.upvoted : undefined}
          aria-busy={busy}
          // Not `disabled`: a disabled button drops keyboard focus mid-vote
          // (WCAG 2.4.3). The click is ignored while busy instead.
          aria-disabled={busy || undefined}
          onClick={press}
        >
          <ThumbsUp aria-hidden />
          {current.upvoted ? t("upvoted") : t("label")}
          <span className="sr-only" lang="en" dir="auto">
            {" "}
            {title}
          </span>
        </PkButton>
        <span className="text-sm text-pk-ink-muted" data-upvote-count>
          {!hydrated && initialCountLabel && !optimistic && !status.data
            ? initialCountLabel
            : t("count", { count: current.upvotes })}
        </span>
        <span aria-live="polite" className="sr-only" data-upvote-status>
          {announcement}
        </span>
      </div>
      {askSignIn && mode !== "member" ? (
        <p role="status" className="text-sm text-pk-ink">
          {t("signIn")}{" "}
          <a
            href={signInHref}
            className="inline-flex min-h-11 min-w-11 items-center font-medium text-pk-accent-text underline underline-offset-4"
          >
            {tState("signInAction")}
          </a>
        </p>
      ) : status.isError && !notice ? (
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
          onRetry={() => vote(!current.upvoted)}
        />
      )}
    </div>
  );
}
