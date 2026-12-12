"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { Check, Pause, Play, Search } from "lucide-react";

import { cn } from "@/lib/utils";

type Audience = "traveller" | "agent";

const EASE = [0.22, 1, 0.36, 1] as const;
const SCENE_MS = 3800;

const STEPS: Record<Audience, { title: string; body: string }[]> = {
  traveller: [
    { title: "Choose your visa", body: "Search for where you are going." },
    { title: "Pick your dates", body: "Mark the appointment dates that suit you." },
    { title: "We book it", body: "Send the request and we take it from here." },
  ],
  agent: [
    { title: "Pick your customer", body: "Choose from your saved customers." },
    { title: "Pick appointment dates", body: "Mark the dates that suit them." },
    { title: "Book", body: "Send the request in one tap." },
  ],
};

const TABS: { id: Audience; label: string }[] = [
  { id: "traveller", label: "For travellers" },
  { id: "agent", label: "For travel agents" },
];

/* ---------------------------------------------------------------- scenes */

function Bar({ w = "w-full", className }: { w?: string; className?: string }) {
  return <div className={cn("h-2 rounded-full bg-muted", w, className)} />;
}

function SearchScene({ t, motionOn }: { t: number; motionOn: boolean }) {
  const word = "Schengen";
  const typed = motionOn ? word.slice(0, Math.max(0, Math.floor((t - 300) / 130))) : word;
  const hit = !motionOn || t > 1700;
  return (
    <div className="w-full space-y-3">
      <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2.5 text-sm">
        <Search className="size-4 text-muted-foreground" aria-hidden />
        <span className="text-foreground">{typed}</span>
        {motionOn && t < 1900 ? (
          <span className="h-4 w-px animate-pulse bg-primary" aria-hidden />
        ) : null}
        {!typed ? <span className="text-muted-foreground">Search destinations</span> : null}
      </div>
      {[0, 1, 2].map((i) => {
        const active = i === 0 && hit;
        return (
          <motion.div
            key={i}
            animate={{ scale: active ? 1.02 : 1, opacity: i === 0 || !hit ? 1 : 0.55 }}
            transition={{ duration: motionOn ? 0.5 : 0, ease: EASE }}
            className={cn(
              "flex items-center gap-3 rounded-2xl border bg-card p-3",
              active ? "border-primary ring-2 ring-primary/30" : "border-border",
            )}
          >
            <div className="size-9 shrink-0 rounded-xl bg-muted" />
            <div className="flex-1 space-y-2">
              {i === 0 ? (
                <span className="text-sm font-medium text-foreground">Schengen visa</span>
              ) : (
                <Bar w="w-2/3" />
              )}
              <Bar w="w-1/3" className="h-1.5" />
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

function CustomerScene({ t, motionOn }: { t: number; motionOn: boolean }) {
  const picked = !motionOn || t > 1400;
  return (
    <div className="w-full space-y-3">
      <p className="text-xs font-medium text-muted-foreground">Saved customers</p>
      {[0, 1, 2].map((i) => (
        <motion.div
          key={i}
          animate={{
            opacity: picked ? (i === 0 ? 0.35 : 0.55) : 1,
          }}
          transition={{ duration: motionOn ? 0.5 : 0, ease: EASE }}
          className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3"
        >
          <div className="size-8 shrink-0 rounded-full bg-muted" />
          <div className="flex-1 space-y-2">
            {i === 0 ? (
              <span className="text-sm text-foreground">Your customer</span>
            ) : (
              <Bar w="w-1/2" />
            )}
          </div>
        </motion.div>
      ))}
      <div className="flex h-11 items-center rounded-2xl border border-dashed border-border px-2">
        <motion.span
          initial={false}
          animate={{
            x: picked ? 0 : -40,
            y: picked ? 0 : -150,
            opacity: picked ? 1 : 0,
          }}
          transition={{ duration: motionOn ? 0.7 : 0, ease: EASE }}
          className="inline-flex items-center gap-1.5 rounded-full border border-primary bg-card px-3 py-1 text-xs font-medium text-foreground ring-2 ring-primary/25"
        >
          <Check className="size-3 text-primary" aria-hidden />
          Your customer
        </motion.span>
        {!picked ? <span className="ml-2 text-xs text-muted-foreground">Select a customer</span> : null}
      </div>
    </div>
  );
}

const PICKS = [9, 10, 16];

function CalendarScene({ t, motionOn }: { t: number; motionOn: boolean }) {
  const count = motionOn ? PICKS.filter((_, i) => t > 700 + i * 700).length : PICKS.length;
  const chosen = PICKS.slice(0, count);
  return (
    <div className="w-full space-y-3">
      <div className="rounded-2xl border border-border bg-card p-3">
        <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => {
            const on = chosen.includes(d);
            return (
              <motion.span
                key={d}
                animate={{ scale: on ? 1.08 : 1 }}
                transition={{ duration: motionOn ? 0.4 : 0, ease: EASE }}
                className={cn(
                  "grid aspect-square place-items-center rounded-full text-[11px] text-foreground",
                  on ? "bg-card font-semibold ring-2 ring-primary" : "text-muted-foreground",
                )}
              >
                {d}
              </motion.span>
            );
          })}
        </div>
      </div>
      <div className="flex min-h-7 flex-wrap gap-1.5">
        {chosen.map((_, i) => (
          <motion.span
            key={i}
            initial={motionOn ? { opacity: 0, y: 8 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: motionOn ? 0.5 : 0, ease: EASE }}
            className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground"
          >
            Date {i + 1}
          </motion.span>
        ))}
      </div>
    </div>
  );
}

function ConfirmScene({
  t,
  motionOn,
  audience,
}: {
  t: number;
  motionOn: boolean;
  audience: Audience;
}) {
  const done = !motionOn || t > 1900;
  const pressed = motionOn && t > 1400 && t <= 1900;
  return (
    <div className="w-full">
      <motion.div
        layout={motionOn}
        transition={{ duration: motionOn ? 0.6 : 0, ease: EASE }}
        className="overflow-hidden rounded-3xl border border-border bg-card p-4"
      >
        {done ? (
          <motion.div
            initial={motionOn ? { opacity: 0, scale: 0.9 } : false}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: motionOn ? 0.6 : 0, ease: EASE }}
            className="flex flex-col items-center gap-3 py-6 text-center"
          >
            <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground">
              <Check className="size-6" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">Request sent</p>
              <p className="mt-1 text-xs text-muted-foreground">
                We&rsquo;ll confirm your appointment
              </p>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground">Review</p>
            <Bar />
            <Bar w="w-3/4" />
            <Bar w="w-1/2" />
            <motion.div
              animate={{ scale: pressed ? 0.94 : 1 }}
              transition={{ duration: 0.25, ease: EASE }}
              className="mx-auto mt-2 w-fit rounded-full bg-primary px-5 py-2 text-xs font-medium text-primary-foreground"
            >
              {audience === "agent" ? "Book appointment" : "Send request"}
            </motion.div>
          </div>
        )}
      </motion.div>
    </div>
  );
}

function Scene({
  audience,
  step,
  t,
  motionOn,
}: {
  audience: Audience;
  step: number;
  t: number;
  motionOn: boolean;
}) {
  if (step === 0) {
    return audience === "traveller" ? (
      <SearchScene t={t} motionOn={motionOn} />
    ) : (
      <CustomerScene t={t} motionOn={motionOn} />
    );
  }
  if (step === 1) return <CalendarScene t={t} motionOn={motionOn} />;
  return <ConfirmScene t={t} motionOn={motionOn} audience={audience} />;
}

/* ------------------------------------------------------------- component */

export function BookingWalkthrough() {
  const reduced = useReducedMotion() ?? false;
  const motionOn = !reduced;
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.3 });

  const [audience, setAudience] = useState<Audience>("traveller");
  const [playing, setPlaying] = useState(true);
  const [pos, setPos] = useState({ step: 0, t: 0 });
  const [tabVisible, setTabVisible] = useState(true);

  useEffect(() => {
    const onVis = () => setTabVisible(!document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const running = motionOn && playing && inView && tabVisible;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 100);
      last = now;
      setPos((p) => {
        const t = p.t + dt;
        return t >= SCENE_MS ? { step: (p.step + 1) % 3, t: 0 } : { step: p.step, t };
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  const selectTab = useCallback((id: Audience) => {
    setAudience(id);
    setPos({ step: 0, t: 0 });
  }, []);

  const selectStep = useCallback((i: number) => {
    setPos({ step: i, t: 0 });
  }, []);

  const steps = STEPS[audience];

  return (
    <section
      ref={rootRef}
      aria-labelledby="booking-walkthrough-title"
      className="bg-background py-16 md:py-32"
    >
      <div className="container-page">
        <div className="mx-auto max-w-3xl text-center">
          <h2
            id="booking-walkthrough-title"
            className="text-4xl font-semibold tracking-tight text-foreground md:text-5xl lg:text-6xl"
          >
            Booked in three steps.
          </h2>
          <p className="mt-4 text-lg text-muted-foreground md:text-xl">
            From choosing a visa to a confirmed appointment, without the back and forth.
          </p>

          <div
            role="tablist"
            aria-label="Who is booking"
            className="mt-8 inline-flex rounded-full border border-border bg-muted p-1"
          >
            {TABS.map((tab) => {
              const active = tab.id === audience;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectTab(tab.id)}
                  className={cn(
                    "focus-brand rounded-full px-4 py-2 text-sm font-medium transition-colors duration-500",
                    active
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-14 grid items-center gap-10 md:mt-20 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] lg:gap-16">
          {/* Steps */}
          <div className="order-2 lg:order-1">
            <ol className="space-y-2">
              {steps.map((s, i) => {
                const active = pos.step === i;
                const fill = active ? (motionOn ? pos.t / SCENE_MS : 1) : 0;
                return (
                  <li key={s.title}>
                    <button
                      type="button"
                      onClick={() => selectStep(i)}
                      aria-current={active ? "step" : undefined}
                      className="focus-brand block w-full rounded-2xl p-4 text-left"
                    >
                      <span
                        className={cn(
                          "block text-xl font-semibold tracking-tight transition-colors duration-500 md:text-2xl",
                          active ? "text-foreground" : "text-muted-foreground/70",
                        )}
                      >
                        {i + 1}. {s.title}
                      </span>
                      <span
                        className={cn(
                          "mt-1 block text-sm text-muted-foreground transition-opacity duration-500",
                          active ? "opacity-100" : "opacity-0 lg:opacity-0",
                          "max-lg:opacity-100",
                        )}
                      >
                        {s.body}
                      </span>
                      <span className="mt-3 block h-0.5 overflow-hidden rounded-full bg-border">
                        <span
                          className="block h-full origin-left rounded-full bg-primary"
                          style={{ transform: `scaleX(${fill})` }}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              disabled={!motionOn}
              aria-label={playing ? "Pause walkthrough" : "Play walkthrough"}
              className="focus-brand mt-4 ml-4 grid size-10 place-items-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-muted disabled:opacity-40"
            >
              {playing && motionOn ? (
                <Pause className="size-4" aria-hidden />
              ) : (
                <Play className="size-4" aria-hidden />
              )}
            </button>
          </div>

          {/* Device frame */}
          <div className="order-1 flex justify-center lg:order-2">
            <div
              className="w-full max-w-[300px] overflow-hidden rounded-[2rem] border border-border bg-card elev-xl md:max-w-[720px]"
              aria-label="Animated preview of the booking flow"
              role="img"
            >
              <div className="hidden items-center gap-2 border-b border-border bg-muted/60 px-4 py-3 md:flex">
                <span className="size-2.5 rounded-full bg-border" />
                <span className="size-2.5 rounded-full bg-border" />
                <span className="size-2.5 rounded-full bg-border" />
                <span className="mx-auto h-5 w-1/3 rounded-full bg-background" />
              </div>
              <div className="mx-auto mt-3 h-1 w-16 rounded-full bg-border md:hidden" />
              <div className="grid min-h-[440px] place-items-center bg-background/60 p-5 md:min-h-[400px] md:p-10">
                <div className="w-full max-w-[320px]">
                  <motion.div
                    key={`${audience}-${pos.step}`}
                    initial={motionOn ? { opacity: 0, y: 14 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: motionOn ? 0.6 : 0, ease: EASE }}
                  >
                    <Scene audience={audience} step={pos.step} t={pos.t} motionOn={motionOn} />
                  </motion.div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-center gap-5">
          <Link
            href="/destinations"
            className="focus-brand inline-flex h-12 items-center rounded-full bg-primary px-7 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Start your booking
          </Link>
          <Link
            href="/partner/register"
            className="focus-brand rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Are you a travel agent? Partner with us &rsaquo;
          </Link>
        </div>
      </div>
    </section>
  );
}
