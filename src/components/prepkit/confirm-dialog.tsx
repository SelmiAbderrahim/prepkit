"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as React from "react";

import { keepOpenForGuide } from "@/lib/prepkit/guide/layer";
import { cn } from "@/lib/utils";

import { PkButton } from "./button";

/**
 * Confirmation for consequential actions. Focus moves to the safe choice
 * (Cancel) when the dialog opens and returns to the trigger on close; Escape
 * cancels. The confirm button shows an in-flight state and the dialog stays
 * open with an inline error if the action fails. `children` adds fields
 * (such as a required reason) under the description; `initialFocus` then
 * takes focus instead of Cancel, and `confirmDisabled` holds the confirm
 * button until the fields are valid.
 */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel,
  pendingLabel,
  errorLabel,
  destructive = false,
  onConfirm,
  children,
  initialFocus,
  confirmDisabled = false,
}: {
  trigger: React.ReactNode;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  pendingLabel: string;
  errorLabel: string;
  destructive?: boolean;
  /** Resolve to close; reject (or return false) to keep it open. */
  onConfirm: () => Promise<boolean | undefined> | boolean | undefined;
  children?: React.ReactNode;
  initialFocus?: React.RefObject<HTMLElement | null>;
  confirmDisabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const cancelRef = React.useRef<HTMLButtonElement>(null);

  const confirm = async () => {
    setPending(true);
    setFailed(false);
    try {
      const result = await onConfirm();
      if (result === false) setFailed(true);
      else setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) setFailed(false);
      }}
    >
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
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
            (initialFocus?.current ?? cancelRef.current)?.focus();
          }}
          className={cn(
            "pk-root fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md flex-col gap-4 rounded-pk-xl border border-pk-line bg-pk-surface p-6 shadow-pk-md",
            "sm:inset-x-0 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2",
          )}
        >
          <DialogPrimitive.Title className="text-lg font-semibold text-pk-ink">
            {title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="text-sm text-pk-ink-muted">
            {description}
          </DialogPrimitive.Description>
          {children}
          {failed ? (
            <p role="alert" className="text-sm font-medium text-pk-danger">
              {errorLabel}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <DialogPrimitive.Close asChild>
              <PkButton ref={cancelRef} variant="secondary" disabled={pending}>
                {cancelLabel}
              </PkButton>
            </DialogPrimitive.Close>
            <PkButton
              variant={destructive ? "danger" : "primary"}
              onClick={confirm}
              disabled={pending || confirmDisabled}
              aria-busy={pending}
            >
              {pending ? pendingLabel : confirmLabel}
            </PkButton>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
