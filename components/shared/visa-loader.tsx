"use client";

import { Logo } from "@/components/shared/logo";
import { cn } from "@/lib/utils";

/**
 * The loading state: the wordmark, breathing gently, with a hairline beneath.
 *
 * Calm and light to match the welcome splash. CSS only, so it works inside a
 * server-rendered `loading.tsx`. Under `prefers-reduced-motion` it is still.
 */

export function VisaLoader({
  label = "Preparing your workspace",
  hint,
  className,
  fullscreen = false,
  tone = "default",
  compact = false,
}: {
  label?: string;
  hint?: string;
  className?: string;
  /** Fills the viewport, for a route-level `loading.tsx`. */
  fullscreen?: boolean;
  /** "dark" for the placements that sit on the ink hero, where the semantic
   *  text tokens would be ink-on-ink. */
  tone?: "default" | "dark";
  /** Half scale, for an inline wait inside a row rather than a whole page. */
  compact?: boolean;
}) {
  const dark = tone === "dark";
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "gap-3" : "gap-5",
        // `fullscreen` is for the cases that replace the entire shell —
        // before the header exists — so it really is the whole window. A
        // loader that sits *inside* a shell must not use it: it would push
        // the content past the fold and leave a gap under the footer.
        fullscreen ? "min-h-screen px-4" : compact ? "py-4" : "py-16",
        className,
      )}
    >
      <span aria-hidden className="vd-pulse">
        <Logo size={compact ? "md" : "lg"} asLink={false} onDark={dark} />
      </span>

      <div className="space-y-2">
        <p
          className={cn(
            "text-sm font-medium",
            dark ? "text-white/85" : "text-foreground",
          )}
        >
          {label}
        </p>
        {hint && (
          <p
            className={cn(
              "max-w-xs text-xs",
              dark ? "text-white/50" : "text-muted-foreground",
            )}
          >
            {hint}
          </p>
        )}
      </div>

      <span className="sr-only">Loading</span>
    </div>
  );
}
