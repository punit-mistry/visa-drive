"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useInView, useReducedMotion } from "motion/react";

import { Reveal } from "@/components/marketing/reveal";

const SOURCES = {
  wide: { src: "/media/launch-16x9.mp4", poster: "/media/launch-16x9-poster.jpg" },
  tall: { src: "/media/launch-9x16.mp4", poster: "/media/launch-9x16-poster.jpg" },
} as const;

/**
 * The launch film. Landscape on desktop, portrait on phones, muted and looping
 * while on screen; the visitor can turn the sound on. With reduced motion it
 * never autoplays: the visitor presses play.
 */
export function LaunchVideo() {
  const sectionRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inView = useInView(sectionRef, { amount: 0.4 });
  const reduceMotion = useReducedMotion();
  const [variant, setVariant] = useState<"wide" | "tall" | null>(null);
  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const pick = () => setVariant(mq.matches ? "wide" : "tall");
    pick();
    mq.addEventListener("change", pick);
    return () => mq.removeEventListener("change", pick);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (inView && !reduceMotion && !userPaused) {
      video.play().catch(() => setPlaying(false));
    } else {
      video.pause();
    }
  }, [inView, reduceMotion, userPaused, variant]);

  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      setUserPaused(false);
      video.play().catch(() => setPlaying(false));
    } else {
      setUserPaused(true);
      video.pause();
    }
  };

  const current = variant ? SOURCES[variant] : null;

  return (
    <section ref={sectionRef} className="bg-surface py-16 md:py-32">
      <div className="container-page">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="text-4xl font-semibold tracking-tight text-foreground md:text-6xl">
            Meet VisaDrive.
          </h2>
          <p className="mt-4 text-lg text-muted-foreground">
            Your next destination. Your visa, simplified.
          </p>
        </Reveal>

        <Reveal className="relative mx-auto mt-12 w-full max-w-[360px] md:mt-16 md:max-w-5xl">
          <div className="relative aspect-[9/16] overflow-hidden rounded-3xl border border-border bg-card elev-xl md:aspect-video">
            {current ? (
              <video
                key={current.src}
                ref={videoRef}
                className="size-full object-cover"
                src={current.src}
                poster={current.poster}
                muted={muted}
                loop
                playsInline
                preload="metadata"
                aria-label="VisaDrive launch film: how booking a visa appointment works"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
              />
            ) : null}
            <div className="absolute right-4 bottom-4 flex gap-2">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? "Turn sound on" : "Turn sound off"}
                aria-pressed={!muted}
                className="focus-brand flex size-11 items-center justify-center rounded-full border border-border bg-background/90 text-foreground elev-sm backdrop-blur transition-colors hover:bg-background"
              >
                {muted ? <VolumeX className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
              </button>
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? "Pause video" : "Play video"}
                className="focus-brand flex size-11 items-center justify-center rounded-full border border-border bg-background/90 text-foreground elev-sm backdrop-blur transition-colors hover:bg-background"
              >
                {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
              </button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
