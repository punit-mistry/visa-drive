"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";

/**
 * A softly waving United States flag, drawn in code, for behind the home hero.
 *
 * No video, no image. Cloth motion = an SVG displacement filter whose
 * turbulence drifts slowly, plus a travelling light/shadow band. Kept quiet:
 * low opacity, desaturated, faded out behind the headline and into the next
 * section, so red never becomes a wash (see CLAUDE.md design system).
 *
 * Motion only runs while the hero is on screen, the tab is visible and the
 * visitor has not asked for reduced motion. Below `md` the costly displacement
 * filter is skipped; only the light band drifts.
 */

// Official proportions (Executive Order 10834), scaled to a 1000-tall hoist.
const W = 1900;
const H = 1000;
const STRIPE = H / 13;
const CANTON_W = 0.76 * H; // 760
const CANTON_H = 7 * STRIPE;

const RED = "#B22234";
const BLUE = "#3C3B6E";

/** One 5-point star of outer radius r centred on (cx, cy). */
function starPath(cx: number, cy: number, r: number) {
  const inner = r * 0.382;
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join("L")}Z`;
}

/** 50 stars: nine rows alternating 6 and 5, as on the real flag. */
const STARS = (() => {
  const dx = CANTON_W / 12;
  const dy = CANTON_H / 10;
  const out: string[] = [];
  for (let row = 1; row <= 9; row++) {
    const six = row % 2 === 1;
    const count = six ? 6 : 5;
    for (let c = 0; c < count; c++) {
      const col = six ? 1 + c * 2 : 2 + c * 2;
      out.push(starPath(col * dx, row * dy, STRIPE * 0.4));
    }
  }
  return out.join("");
})();

const INTENSITY = {
  subtle: { light: 0.3, dark: 0.13 },
  medium: { light: 0.4, dark: 0.18 },
} as const;

/** Loop length in ms; every oscillation below uses a whole number of cycles. */
const LOOP = 10_000;

export function HeroFlagBackdrop({
  intensity = "subtle",
  className,
}: {
  intensity?: "subtle" | "medium";
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const turbRef = useRef<SVGFETurbulenceElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef);
  const reduced = useReducedMotion();
  const [wide, setWide] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const filterId = `flag-wave-${useId().replace(/:/g, "")}`;

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const running = inView && tabVisible && !reduced;
  const useFilter = wide && !reduced;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    // Resume from where we paused so the cloth does not jump.
    const t0 = performance.now() - (Number(rootRef.current?.dataset.t) || 0);
    const tick = (now: number) => {
      const t = now - t0;
      const p = (t % LOOP) / LOOP; // 0..1
      const phase = p * Math.PI * 2;
      if (rootRef.current) rootRef.current.dataset.t = String(t % LOOP);
      if (turbRef.current) {
        const fx = 0.0045 + 0.0012 * Math.sin(phase);
        const fy = 0.011 + 0.003 * Math.cos(phase);
        turbRef.current.setAttribute("baseFrequency", `${fx.toFixed(5)} ${fy.toFixed(5)}`);
      }
      if (sheenRef.current) {
        sheenRef.current.style.transform = `translate3d(${(-30 + p * 60).toFixed(2)}%,0,0)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  const level = INTENSITY[intensity];

  return (
    <div
      ref={rootRef}
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 overflow-hidden",
        className,
      )}
      style={
        {
          "--flag-o": level.light,
          "--flag-o-dark": level.dark,
        } as React.CSSProperties
      }
    >
      {/* Fills the hero edge to edge at any size (slice = cover). Scaled up a
          little so waving and rotation never expose an empty edge. Absolute,
          so it can never make the hero taller. */}
      <div className="absolute inset-0 scale-[1.12] opacity-(--flag-o) saturate-[0.95] dark:opacity-(--flag-o-dark)">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block size-full"
          style={{ transform: "rotate(-3deg) scale(1.08)" }}
          preserveAspectRatio="xMinYMid slice"
          focusable="false"
        >
          <defs>
            <filter
              id={filterId}
              x="-8%"
              y="-12%"
              width="116%"
              height="124%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                ref={turbRef}
                type="fractalNoise"
                baseFrequency="0.0045 0.011"
                numOctaves="2"
                seed="7"
                result="noise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="noise"
                scale="70"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
          <g filter={useFilter ? `url(#${filterId})` : undefined}>
            <rect width={W} height={H} fill="#fff" />
            {Array.from({ length: 7 }, (_, i) => (
              <rect
                key={i}
                y={i * 2 * STRIPE}
                width={W}
                height={STRIPE}
                fill={RED}
              />
            ))}
            <rect width={CANTON_W * 1} height={CANTON_H} fill={BLUE} />
            <path d={STARS} fill="#fff" />
          </g>
        </svg>

        {/* Moving light and shadow across the cloth. */}
        <div className="absolute inset-0 overflow-hidden mix-blend-multiply">
          <div
            ref={sheenRef}
            className="absolute inset-y-0 -left-1/2 w-[200%]"
            style={{
              background:
                "linear-gradient(100deg, rgba(255,255,255,0.55) 0%, rgba(0,0,0,0.28) 12%, rgba(255,255,255,0.6) 25%, rgba(0,0,0,0.22) 38%, rgba(255,255,255,0.55) 50%, rgba(0,0,0,0.28) 62%, rgba(255,255,255,0.6) 75%, rgba(0,0,0,0.22) 88%, rgba(255,255,255,0.55) 100%)",
            }}
          />
        </div>
      </div>

      {/* Keep the headline and search on clean paper. */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 38% 46% at 50% 48%, var(--background) 40%, transparent 100%)",
        }}
      />
      {/* Fade into the next section. */}
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-background to-transparent" />
    </div>
  );
}
