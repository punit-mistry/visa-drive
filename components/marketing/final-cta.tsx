"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Reveal } from "@/components/marketing/reveal";
import { Button } from "@/components/ui/button";
import { LEGAL } from "@/lib/constants/site";

/**
 * Closing frame.
 *
 * It used to sit on a night photograph with a looping video behind it. Both
 * were decoration, both were held at 30% under a scrim, and neither said
 * anything the two buttons do not — so the section is just the ask now, on
 * paper. Both buttons go somewhere real: the catalogue, where an application
 * actually begins, and the contact form.
 */

export function FinalCta({
  title = "Your next chapter starts here.",
  description = "Make your next international journey a little simpler with VisaDrive.",
  primaryHref = "/destinations",
  primaryLabel = "Start your visa journey",
  secondaryHref = "/contact",
  secondaryLabel = "Talk to an expert",
  withDisclaimer = true,
}: {
  title?: string;
  description?: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  withDisclaimer?: boolean;
}) {
  return (
    <section className="bg-surface py-16 md:py-32">
      <div className="container-page">
        <Reveal className="mx-auto flex max-w-2xl flex-col items-center text-center">
          <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            {title}
          </h2>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
            {description}
          </p>

          <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button
              asChild
              size="lg"
              className="h-12 rounded-full px-8 text-[15px] font-semibold"
            >
              <Link href={primaryHref}>
                {primaryLabel}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 rounded-full px-8 text-[15px] font-semibold"
            >
              <Link href={secondaryHref}>{secondaryLabel}</Link>
            </Button>
          </div>

          {withDisclaimer && (
            <p className="mt-12 max-w-xl border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground">
              {LEGAL.noGuarantee}
            </p>
          )}
        </Reveal>
      </div>
    </section>
  );
}
