"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { Reveal } from "@/components/marketing/reveal";
import { ServiceIndexList } from "@/components/marketing/services-section";

/**
 * The service lines on a page that is about something else (About). Read from
 * `MARKETING_SERVICES` via ServiceIndexList.
 */
export function ServicesEditorial() {
  return (
    <section className="bg-background py-16 md:py-28">
      <div className="container-page">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            What we do.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            The parts of a visa application that most often go wrong.
          </p>
        </Reveal>

        <ServiceIndexList className="mt-14" />

        <Reveal className="mt-10 text-center">
          <Link
            href="/services"
            className="inline-flex items-center gap-0.5 rounded-sm text-sm font-medium text-brand focus-brand"
          >
            All services
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
