"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import * as React from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { pkButtonVariants } from "../button";
import { ClientButton } from "../hydration";

/**
 * Drawer for navigation that does not fit a narrow screen. The links are
 * server-rendered children; this leaf only owns open state and closes after
 * a navigation. It opens from the inline start edge, mirrored in RTL.
 */
export function MobileMenu({
  label,
  title,
  description,
  closeLabel,
  triggerClassName,
  triggerContent,
  side = "start",
  children,
}: {
  label: string;
  title: string;
  description: string;
  closeLabel: string;
  triggerClassName?: string;
  triggerContent?: React.ReactNode;
  side?: "start" | "end";
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname();
  const previous = React.useRef(pathname);

  React.useEffect(() => {
    if (previous.current !== pathname) {
      previous.current = pathname;
      setOpen(false);
    }
  }, [pathname]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <ClientButton
          className={cn(
            pkButtonVariants({
              variant: "ghost",
              size: triggerContent ? "md" : "icon",
            }),
            triggerClassName,
          )}
          aria-label={triggerContent ? undefined : label}
        >
          {triggerContent ?? <Menu aria-hidden className="size-5" />}
        </ClientButton>
      </SheetTrigger>
      <SheetContent
        side={side}
        closeLabel={closeLabel}
        data-pk-portal
        className="pk-root w-[85vw] max-w-xs overflow-y-auto border-pk-line bg-pk-surface"
      >
        <SheetTitle className="text-lg font-semibold text-pk-ink">
          {title}
        </SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
