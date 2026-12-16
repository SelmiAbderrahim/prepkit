"use client";

import { useEffect, useRef, useState } from "react";

import { PkButton } from "@/components/prepkit/button";

import { memberApi, memberErrorCode } from "@/lib/prepkit/member-client";
import type { FavoriteTargetType } from "@/lib/prepkit/roadmaps";
import { UNDO_MS } from "@/lib/prepkit/undo";

/**
 * Row actions for the member lists (prompt 58). Each runs on the server
 * against the session member. The page is read again after a change, so the
 * list always shows what the server holds.
 */

type Failure = "offline" | "failed";

function failureOf(error: unknown): Failure {
  return memberErrorCode(error) === null ? "offline" : "failed";
}

/**
 * Delete one practice session with its transcript and feedback. Deleting is
 * permanent, so the button asks once before it calls the server.
 */
export function DeleteSessionButton({
  sessionId,
  describedBy,
  labels,
}: {
  sessionId: string;
  /** Id of the row text that says which session this is. */
  describedBy: string;
  labels: {
    action: string;
    confirm: string;
    confirmAction: string;
    pending: string;
    cancel: string;
    offline: string;
    failed: string;
  };
}) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const busy = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  // Keep keyboard focus on the control that replaced the one just used.
  useEffect(() => {
    if (asking) cancel.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [asking]);

  async function remove() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFailure(null);
    try {
      await memberApi().interview.delete.mutate({ sessionId });
      window.location.reload();
    } catch (error) {
      busy.current = false;
      setPending(false);
      setFailure(failureOf(error));
    }
  }

  if (!asking) {
    return (
      <PkButton
        ref={trigger}
        type="button"
        variant="ghost"
        aria-describedby={describedBy}
        onClick={() => setAsking(true)}
      >
        {labels.action}
      </PkButton>
    );
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-sm text-pk-ink">{labels.confirm}</p>
      <div className="flex flex-wrap gap-3">
        <PkButton
          type="button"
          variant="danger"
          aria-describedby={describedBy}
          aria-busy={pending}
          disabled={pending}
          onClick={() => void remove()}
        >
          {pending ? labels.pending : labels.confirmAction}
        </PkButton>
        <PkButton
          ref={cancel}
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => {
            returnFocus.current = true;
            setFailure(null);
            setAsking(false);
          }}
        >
          {labels.cancel}
        </PkButton>
      </div>
      {failure ? (
        <p role="alert" className="text-sm font-medium text-pk-danger">
          {labels[failure]}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Remove one saved item. It also works for an item that is no longer listed,
 * which has no page of its own to remove it from.
 */
export function RemoveSavedButton({
  targetType,
  targetId,
  describedBy,
  labels,
}: {
  targetType: FavoriteTargetType;
  targetId: string;
  /** Id of the row text that names the saved item. */
  describedBy: string;
  labels: {
    action: string;
    pending: string;
    offline: string;
    failed: string;
    /** Prompt 70 P2-3: "Removed…" and "Undo". */
    removed?: string;
    undo?: string;
  };
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [removed, setRemoved] = useState(false);
  const busy = useRef(false);
  const reload = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (reload.current) clearTimeout(reload.current);
    },
    [],
  );

  async function write(favorite: boolean) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFailure(null);
    try {
      await memberApi().roadmaps.toggleFavorite.mutate({
        targetType,
        targetId,
        favorite,
      });
      busy.current = false;
      setPending(false);
      setRemoved(!favorite);
      if (reload.current) clearTimeout(reload.current);
      reload.current = null;
      // The list refreshes once Undo has had its five seconds.
      if (!favorite)
        reload.current = setTimeout(() => window.location.reload(), UNDO_MS);
    } catch (error) {
      busy.current = false;
      setPending(false);
      setFailure(failureOf(error));
    }
  }

  if (removed && labels.removed && labels.undo)
    return (
      <p
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center gap-x-2 text-sm text-pk-ink"
        data-saved-undo
      >
        <span>{labels.removed}</span>
        <PkButton
          type="button"
          variant="link"
          aria-describedby={describedBy}
          aria-busy={pending}
          onClick={() => void write(true)}
        >
          {labels.undo}
        </PkButton>
      </p>
    );

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <PkButton
        type="button"
        variant="ghost"
        aria-describedby={describedBy}
        aria-busy={pending}
        disabled={pending}
        onClick={() => void write(false)}
      >
        {pending ? labels.pending : labels.action}
      </PkButton>
      {failure ? (
        <p role="alert" className="text-sm font-medium text-pk-danger">
          {labels[failure]}
        </p>
      ) : null}
    </div>
  );
}
