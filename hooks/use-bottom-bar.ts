"use client";

import { useEffect } from "react";

type Breakpoint = "sm" | "lg";

/** Mounted pinned bars per breakpoint, so one unmounting never clears another. */
const counts: Record<Breakpoint, number> = { sm: 0, lg: 0 };

function sync() {
  const root = document.documentElement;
  if (counts.lg > 0) root.dataset.bottomBar = "lg";
  else if (counts.sm > 0) root.dataset.bottomBar = "sm";
  else delete root.dataset.bottomBar;
}

/**
 * Declares that the page pins a bar to the bottom of the viewport below the
 * given breakpoint. `.float-lift` elements (WhatsApp, help, back-to-top) read
 * `html[data-bottom-bar]` in globals.css and lift clear of it. Reference
 * counted: the attribute stays set until the last pinned bar unmounts, and
 * "lg" wins over "sm" when both are mounted. Pass `enabled: false` to opt out.
 */
export function useBottomBar(breakpoint: Breakpoint, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    counts[breakpoint] += 1;
    sync();
    return () => {
      counts[breakpoint] -= 1;
      sync();
    };
  }, [breakpoint, enabled]);
}
