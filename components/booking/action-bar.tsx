"use client";

import * as React from "react";

import { useBottomBar } from "@/hooks/use-bottom-bar";
import { cn } from "@/lib/utils";

/**
 * Back / Next / Submit row. Pinned to the bottom of the viewport on mobile
 * (hairline top border, safe-area padding) and inline on desktop. A spacer
 * keeps the last form fields clear of the pinned bar.
 */
export function ActionBar({
  children,
  className,
  pinned = true,
}: {
  children: React.ReactNode;
  className?: string;
  /** false renders inline at every size: no spacer, no bottom-bar signal. */
  pinned?: boolean;
}) {
  useBottomBar("sm", pinned);
  return (
    <>
      {pinned && (
        <div aria-hidden className="h-[calc(5rem+env(safe-area-inset-bottom))] sm:hidden" />
      )}
      <div
        className={cn(
          "flex items-center justify-between gap-3",
          pinned
            ? "max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-30 max-sm:border-t max-sm:border-border max-sm:bg-background/95 max-sm:px-4 max-sm:pt-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:backdrop-blur-sm"
            : "max-sm:pt-3",
          "sm:border-t sm:border-border sm:pt-5",
          className,
        )}
      >
        {children}
      </div>
    </>
  );
}
