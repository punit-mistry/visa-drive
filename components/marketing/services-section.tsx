"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { Reveal, RevealItem } from "@/components/marketing/reveal";
import type { SectionTone } from "@/components/marketing/section";
import {
  MARKETING_SERVICES,
  type MarketingService,
} from "@/components/marketing/services";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Mirrors Section's grounds for the one section that builds its own shell. */
const SECTION_GROUND: Record<SectionTone, string> = {
  default: "bg-background",
  surface: "bg-surface",
  paper: "bg-surface",
  dark: "bg-surface",
};

/**
 * A clean grid of service cards. Each card is one link to the service page.
 * Name and summary are read from `MARKETING_SERVICES` — nothing is written
 * twice and nothing is advertised that the business does not do.
 */
export function ServiceIndexList({
  services = MARKETING_SERVICES,
  className,
}: {
  services?: MarketingService[];
  className?: string;
}) {
  return (
    <ul
      className={cn("grid gap-5 sm:grid-cols-2 lg:grid-cols-3", className)}
    >
      {services.map((service, index) => (
        <RevealItem as="li" key={service.key} index={index} className="flex">
          <Link
            href={`/services/${service.slug}`}
            className="group flex w-full flex-col rounded-3xl border border-border bg-card p-8 transition-shadow duration-300 hover:elev-sm focus-brand"
          >
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              {service.name}
            </h3>
            <p className="mt-3 flex-1 text-[15px] leading-relaxed text-muted-foreground">
              {service.summary}
            </p>
            <span className="mt-6 inline-flex items-center gap-0.5 text-sm font-medium text-brand">
              Learn more
              <ChevronRight
                className="size-4 transition-transform duration-300 group-hover:translate-x-0.5"
                aria-hidden
              />
            </span>
          </Link>
        </RevealItem>
      ))}
    </ul>
  );
}

/**
 * The service lines VisaDrive already sells. Used on the Services page;
 * `tone="surface"` puts it on the alternate surface ground.
 */
export function ServicesSection({
  tone = "default",
  showIntro = true,
  className,
}: {
  tone?: SectionTone;
  showIntro?: boolean;
  className?: string;
}) {
  return (
    <section className={cn(SECTION_GROUND[tone], "py-16 md:py-28", className)}>
      <div className="container-page">
        {showIntro && (
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              The work we take off your hands.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
              Forms, appointments and interview preparation.
            </p>
          </Reveal>
        )}

        <ServiceIndexList className={cn(showIntro && "mt-14")} />

        <Reveal className="mt-12 text-center">
          <p className="text-sm text-muted-foreground">
            Not sure which fits? Tell us what you need and we will say honestly
            whether we can help.
          </p>
          <Button asChild className="mt-5 h-11 rounded-full px-7">
            <Link href="/contact">Talk to an expert</Link>
          </Button>
        </Reveal>
      </div>
    </section>
  );
}
