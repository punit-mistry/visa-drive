"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { Logo } from "@/components/shared/logo";

/**
 * Route feedback for client-side navigation: a slim top progress bar, plus a
 * brief full-screen "curtain" (light sheet, logo, hairline fill) that echoes
 * the welcome splash.
 *
 * Both start on a plain left-click on a same-origin link (never intercepted or
 * delayed) and finish when the route arrives. The bar completes on a pathname
 * or query change; the curtain only appears when the pathname will change, so
 * hash links, same-path filter/search updates, downloads, new-tab and modified
 * clicks never flash it. A watchdog finishes both regardless, so neither can
 * stay on screen. The curtain is its own fixed element and never takes pointer
 * events. Under reduced motion the curtain is skipped and the bar remains —
 * progress is information, not decoration.
 */

const WATCHDOG_MS = 10_000;
const CURTAIN_WATCHDOG_MS = 4_000;
const CURTAIN_IN_MS = 180;
const CURTAIN_MIN_MS = 250;
const CURTAIN_OUT_MS = 350;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const key = `${pathname}?${search}`;

  const [value, setValue] = useState(0);
  const [visible, setVisible] = useState(false);
  // Curtain: mounted while `curtain`, opaque while `curtainOn`.
  const [curtain, setCurtain] = useState(false);
  const [curtainOn, setCurtainOn] = useState(false);
  const [curtainLine, setCurtainLine] = useState(0);

  const active = useRef(false);
  const trickle = useRef<ReturnType<typeof setInterval> | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);
  const curtainTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const curtainStart = useRef(0);
  const curtainActive = useRef(false);
  const lastKey = useRef(key);
  const lastPath = useRef(pathname);

  const clearCurtainTimers = () => {
    curtainTimers.current.forEach(clearTimeout);
    curtainTimers.current = [];
  };

  const endCurtain = () => {
    if (!curtainActive.current) return;
    curtainActive.current = false;
    clearCurtainTimers();
    setCurtainLine(100);
    const wait = Math.max(
      0,
      CURTAIN_MIN_MS - (Date.now() - curtainStart.current),
    );
    curtainTimers.current.push(
      setTimeout(() => setCurtainOn(false), wait),
      setTimeout(() => setCurtain(false), wait + CURTAIN_OUT_MS + 50),
    );
  };

  const startCurtain = () => {
    clearCurtainTimers();
    curtainActive.current = true;
    curtainStart.current = Date.now();
    setCurtain(true);
    setCurtainLine(0);
    // Two frames so the opacity transition has a starting point to run from.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setCurtainOn(true);
        setCurtainLine(85);
      }),
    );
    curtainTimers.current.push(setTimeout(endCurtain, CURTAIN_WATCHDOG_MS));
  };

  // Finish on arrival.
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      endCurtain();
    }
    if (!active.current) return;
    active.current = false;
    if (trickle.current) clearInterval(trickle.current);
    if (watchdog.current) clearTimeout(watchdog.current);
    setValue(100);
    hide.current = setTimeout(() => {
      setVisible(false);
      setValue(0);
    }, 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pathname]);

  // Start on click.
  useEffect(() => {
    const finishNow = () => {
      active.current = false;
      if (trickle.current) clearInterval(trickle.current);
      setValue(100);
      endCurtain();
      hide.current = setTimeout(() => {
        setVisible(false);
        setValue(0);
      }, 300);
    };

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }

      if (hide.current) clearTimeout(hide.current);
      if (trickle.current) clearInterval(trickle.current);
      if (watchdog.current) clearTimeout(watchdog.current);
      active.current = true;
      setVisible(true);
      setValue(12);
      trickle.current = setInterval(() => {
        // Ease toward 90 and never reach it on its own.
        setValue((v) => (v < 90 ? v + (90 - v) * 0.12 : v));
      }, 200);
      watchdog.current = setTimeout(finishNow, WATCHDOG_MS);

      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const inAdmin =
        window.location.pathname.startsWith("/admin") ||
        url.pathname.startsWith("/admin");
      if (url.pathname !== window.location.pathname && !reduced && !inAdmin) {
        startCurtain();
      }
    };

    // Bubble phase: by now `Link` has handled it, and a `defaultPrevented`
    // click that is not a navigation is correctly ignored.
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      if (trickle.current) clearInterval(trickle.current);
      if (hide.current) clearTimeout(hide.current);
      if (watchdog.current) clearTimeout(watchdog.current);
      clearCurtainTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {curtain && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-[105] flex flex-col items-center justify-center gap-5 bg-background"
          style={{
            opacity: curtainOn ? 1 : 0,
            transition: `opacity ${
              curtainOn ? CURTAIN_IN_MS : CURTAIN_OUT_MS
            }ms ${curtainOn ? "ease-out" : EASE}`,
          }}
        >
          <div
            style={{
              transform: curtainOn ? "scale(1)" : "scale(0.97)",
              transition: `transform ${CURTAIN_IN_MS + 120}ms ${EASE}`,
            }}
          >
            <Logo size="lg" asLink={false} className="text-3xl" />
          </div>
          <span className="h-0.5 w-28 overflow-hidden rounded-full bg-border">
            <span
              className="block h-full rounded-full bg-brand-strong"
              style={{
                width: `${curtainLine}%`,
                transition: `width ${
                  curtainLine === 100 ? 200 : 900
                }ms ${EASE}`,
              }}
            />
          </span>
        </div>
      )}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-[110] h-0.5"
        style={{ opacity: visible ? 1 : 0, transition: "opacity 200ms ease" }}
      >
        <div
          className="h-full bg-brand-strong shadow-[0_0_10px_rgba(198,34,34,0.55),0_0_4px_rgba(198,34,34,0.4)] motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out"
          style={{ width: `${value}%` }}
        />
      </div>
    </>
  );
}
