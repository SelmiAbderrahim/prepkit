"use client";

import {
  Award,
  Binary,
  BookOpen,
  Building2,
  ChevronDown,
  CircleHelp,
  Code,
  Database,
  Library,
  Map as MapIcon,
  MessagesSquare,
  Network,
  ShieldAlert,
  Tags,
} from "lucide-react";
import Link from "next/link";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { ClientButton } from "../hydration";

const ICONS: Record<string, typeof BookOpen> = {
  all: Library,
  roadmaps: MapIcon,
  questions: CircleHelp,
  companies: Building2,
  "company-policies": ShieldAlert,
  algorithms: Binary,
  "system-design": Network,
  behavioral: MessagesSquare,
  "data-engineering": Database,
  "guide-best": Award,
  "guide-topic": Tags,
  "guide-language": Code,
  "guide-role": MapIcon,
};

export type DirectoryMenuItem = { id: string; label: string; href: string };

/**
 * "Directory" mega-menu: every category with an icon, plus all resources.
 * The header's "Guides" menu reuses it for the published guide hubs.
 */
export function DirectoryMenu({
  label,
  items,
  className,
}: {
  label: string;
  items: readonly DirectoryMenuItem[];
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ClientButton
          className={cn(
            "group inline-flex min-h-11 items-center gap-1 rounded-pk px-3 text-sm text-pk-ink-muted transition-colors hover:text-pk-ink data-[state=open]:text-pk-ink",
            className,
          )}
        >
          {label}
          <ChevronDown
            aria-hidden
            className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none"
          />
        </ClientButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={8}
        className="pk-root grid w-[min(34rem,calc(100vw-2rem))] grid-cols-1 gap-1 rounded-pk-xl border border-pk-line-strong bg-pk-raised p-2 shadow-pk-lg sm:grid-cols-2"
      >
        {items.map((item) => {
          const Icon = ICONS[item.id] ?? BookOpen;
          return (
            <DropdownMenuItem key={item.id} asChild>
              <Link
                prefetch={false}
                href={item.href}
                className="flex min-h-12 cursor-pointer items-center gap-3 rounded-pk px-3 text-sm text-pk-ink outline-none focus:bg-pk-surface data-[highlighted]:bg-pk-surface"
              >
                <span className="flex size-9 items-center justify-center rounded-pk border border-pk-line bg-pk-sunken text-pk-accent-text">
                  <Icon aria-hidden className="size-4" />
                </span>
                {item.label}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
