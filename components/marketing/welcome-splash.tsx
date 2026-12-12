"use client";

import { useEffect, useState } from "react";

import { Logo } from "@/components/shared/logo";

/**
 * The welcome screen, shown once per browsing session.
 *
 * Light, calm and brief (about 1.1s): the wordmark eases in, a hairline fills
 * beneath it, then the sheet fades away. The fade runs on a CSS timer, so the
 * splash leaves whether or not JavaScript arrives, and it never takes pointer
 * events — it cannot trap anyone. It is `aria-hidden` and carries no content
 * that is not also on the page.
 *
 * The flag is read by a blocking script in `<head>` (`SPLASH_GUARD`) so a
 * returning navigation never flashes it. Reduced motion hides it in CSS.
 */

const STORAGE_KEY = "vd:welcomed";
/** Animation total (1.1s) plus a little slack, then unmount. */
const UNMOUNT_MS = 1200;

/** Runs before first paint, from the document head. */
export const SPLASH_GUARD = `(function(){try{if(sessionStorage.getItem(${JSON.stringify(
  STORAGE_KEY,
)}))document.documentElement.setAttribute("data-welcomed","");}catch(e){}})();`;

export function WelcomeSplash() {
  const [gone, setGone] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, "1");
    } catch {
      /* Private mode or blocked storage: it simply shows again next time. */
    }
    const timer = setTimeout(() => setGone(true), UNMOUNT_MS);
    return () => clearTimeout(timer);
  }, []);

  if (gone) return null;

  return (
    <div
      aria-hidden
      className="vd-splash pointer-events-none fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-background"
    >
      <div className="vd-splash-mark">
        <Logo size="lg" asLink={false} className="text-4xl" />
      </div>
      <span className="h-0.5 w-28 overflow-hidden rounded-full bg-border">
        <span className="vd-splash-line block h-full w-full rounded-full bg-brand-strong" />
      </span>
    </div>
  );
}
