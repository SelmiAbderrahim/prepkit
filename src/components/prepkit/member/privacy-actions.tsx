"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useId, useRef, useState } from "react";

import { PkButton } from "@/components/prepkit/button";
import { pkControlClass } from "@/components/prepkit/field";
import { guideDid, guideTarget } from "@/lib/prepkit/guide/entry";
import { keepOpenForGuide } from "@/lib/prepkit/guide/layer";
import { matchesAccountEmail } from "@/lib/prepkit/member-area";
import {
  memberApi,
  memberErrorCode,
  memberRequestId,
} from "@/lib/prepkit/member-client";

/**
 * Privacy leaves (prompt 37): download a JSON copy of the member's data and
 * delete the account. Both run on the server against the session member;
 * the browser only confirms intent and saves the file.
 */

function serverText(
  error: unknown,
  fallback: { offline: string; failed: string },
): string {
  const code = memberErrorCode(error);
  if (code === null) return fallback.offline;
  if (
    (code === "BAD_REQUEST" ||
      code === "CONFLICT" ||
      code === "TOO_MANY_REQUESTS") &&
    error instanceof Error &&
    error.message
  ) {
    return error.message;
  }
  return fallback.failed;
}

export function ExportDataButton({
  fileName,
  labels,
}: {
  fileName: string;
  labels: {
    action: string;
    pending: string;
    done: string;
    offline: string;
    failed: string;
  };
}) {
  const [state, setState] = useState<
    { kind: "idle" | "pending" | "done" } | { kind: "error"; text: string }
  >({ kind: "idle" });
  const pendingRef = useRef(false);

  const run = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setState({ kind: "pending" });
    try {
      const data = await memberApi().account.exportData.mutate({
        requestId: memberRequestId(),
      });
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 0);
      pendingRef.current = false;
      setState({ kind: "done" });
      // Prompt 71 P7.3: the copy was made and handed to the browser.
      guideDid("data-exported");
    } catch (error) {
      pendingRef.current = false;
      setState({ kind: "error", text: serverText(error, labels) });
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <PkButton
        type="button"
        variant="secondary"
        onClick={run}
        disabled={state.kind === "pending"}
        aria-busy={state.kind === "pending"}
        aria-describedby="pk-export-status"
        {...guideTarget("privacy.export")}
      >
        {state.kind === "pending" ? labels.pending : labels.action}
      </PkButton>
      <p
        id="pk-export-status"
        role={state.kind === "error" ? "alert" : "status"}
        className={
          state.kind === "error"
            ? "text-sm font-medium text-pk-danger"
            : "text-sm text-pk-ink-muted"
        }
      >
        {state.kind === "done"
          ? labels.done
          : state.kind === "error"
            ? state.text
            : ""}
      </p>
    </div>
  );
}

/** Remove key-free local PrepKit drafts and guest state on this device. */
function clearLocalPrepkitState() {
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      const keys: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (key?.startsWith("prepkit")) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    } catch {
      // Storage may be blocked; the server account is already gone.
    }
  }
}

export function DeleteAccountDialog({
  email,
  afterDeleteHref,
  labels,
}: {
  email: string;
  afterDeleteHref: string;
  labels: {
    trigger: string;
    title: string;
    body: string;
    confirmField: string;
    confirmHint: string;
    mismatch: string;
    confirm: string;
    pending: string;
    cancel: string;
    offline: string;
    failed: string;
  };
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const matches = matchesAccountEmail(typed, email);

  const confirm = async () => {
    if (pending) return;
    if (!matches) {
      setError(labels.mismatch);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await memberApi().account.deleteAccount.mutate({
        confirmEmail: typed,
        requestId: memberRequestId(),
      });
      clearLocalPrepkitState();
      window.location.replace(afterDeleteHref);
    } catch (cause) {
      setError(serverText(cause, labels));
      setPending(false);
    }
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) {
          setTyped("");
          setError(null);
        }
      }}
    >
      <DialogPrimitive.Trigger asChild>
        <PkButton type="button" variant="danger">
          {labels.trigger}
        </PkButton>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-pk-portal
          className="fixed inset-0 z-50 bg-pk-overlay/50"
        />
        <DialogPrimitive.Content
          data-pk-portal
          // Prompt 71 P7.2: a press on the guide's card is not "outside".
          onInteractOutside={keepOpenForGuide}
          role="alertdialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
          className="pk-root fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md flex-col gap-4 rounded-pk-xl border border-pk-line bg-pk-surface p-6 shadow-pk-md sm:inset-x-0 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2"
        >
          <DialogPrimitive.Title className="text-lg font-semibold text-pk-ink">
            {labels.title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="text-sm text-pk-ink-muted">
            {labels.body}
          </DialogPrimitive.Description>
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${id}-email`}
                className="text-sm font-medium text-pk-ink"
              >
                {labels.confirmField}
              </label>
              <input
                id={`${id}-email`}
                type="email"
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                  setError(null);
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
                className={pkControlClass}
              />
              <p id={`${id}-hint`} className="text-xs text-pk-ink-muted">
                {labels.confirmHint}
              </p>
            </div>
            {error ? (
              <p
                id={`${id}-error`}
                role="alert"
                className="text-sm font-medium text-pk-danger"
              >
                {error}
              </p>
            ) : null}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <DialogPrimitive.Close asChild>
                <PkButton
                  ref={cancelRef}
                  type="button"
                  variant="secondary"
                  disabled={pending}
                >
                  {labels.cancel}
                </PkButton>
              </DialogPrimitive.Close>
              <PkButton
                type="submit"
                variant="danger"
                disabled={pending || !matches}
                aria-busy={pending}
              >
                {pending ? labels.pending : labels.confirm}
              </PkButton>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
