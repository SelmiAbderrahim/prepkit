"use client";

import { withGuideLayer } from "@/lib/prepkit/guide/layer";
import { cn } from "@/lib/utils";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import * as React from "react";

const Sheet = DialogPrimitive.Root;
const SheetTrigger = DialogPrimitive.Trigger;
const SheetClose = DialogPrimitive.Close;
const SheetPortal = DialogPrimitive.Portal;
const SheetTitle = DialogPrimitive.Title;
const SheetDescription = DialogPrimitive.Description;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-pk-overlay/50 backdrop-blur-sm",
      "data-[state=open]:animate-in data-[state=closed]:animate-out",
      "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      "motion-reduce:animate-none",
      className,
    )}
    {...props}
  />
));
SheetOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * The drawer slides from a logical edge. "start" / "end" map to the inline
 * edges so the panel opens from the correct side in both LTR and RTL — Radix
 * does not handle this for us, so we anchor with logical `start-0`/`end-0` and
 * pick the slide-in direction from the document `dir` resolved by the layout.
 * Because Tailwind's `slide-in-from-left/right` are physical, we mirror them
 * with RTL variants.
 */
type Side = "start" | "end" | "bottom";

const SIDE_CLASSES: Record<Side, string> = {
  bottom:
    "inset-x-0 bottom-0 w-full border-t data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
  start:
    "inset-y-0 start-0 h-full w-3/4 max-w-sm border-e " +
    "data-[state=open]:slide-in-from-left rtl:data-[state=open]:slide-in-from-right " +
    "data-[state=closed]:slide-out-to-left rtl:data-[state=closed]:slide-out-to-right",
  end:
    "inset-y-0 end-0 h-full w-3/4 max-w-sm border-s " +
    "data-[state=open]:slide-in-from-right rtl:data-[state=open]:slide-in-from-left " +
    "data-[state=closed]:slide-out-to-right rtl:data-[state=closed]:slide-out-to-left",
};

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  side?: Side;
  closeLabel?: string;
}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(({ className, children, side = "start", closeLabel, ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed z-50 flex flex-col gap-4 border-pk-line bg-pk-surface p-6 text-pk-ink shadow-pk-md",
        "data-[state=open]:animate-in data-[state=closed]:animate-out duration-300",
        "motion-reduce:animate-none motion-reduce:transition-none",
        SIDE_CLASSES[side],
        className,
      )}
      {...props}
      // Prompt 71 P7.2: a press on the guide's card is not "outside".
      onInteractOutside={withGuideLayer(props.onInteractOutside)}
    >
      {children}
      <DialogPrimitive.Close
        className={cn(
          "absolute end-4 top-4 inline-flex size-11 items-center justify-center rounded-pk text-pk-ink-muted transition-colors duration-150",
          "hover:bg-pk-sunken hover:text-pk-ink",
        )}
        aria-label={closeLabel}
      >
        <X className="size-5" aria-hidden />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = DialogPrimitive.Content.displayName;

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetDescription,
};
