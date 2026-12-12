import type { SectionTone } from "@/components/marketing/section";
import Link from "next/link";
import {
  ChevronRight,
  FileText,
  MapPinned,
  Radar,
  Upload,
  type LucideIcon,
} from "lucide-react";

import { Reveal, RevealItem } from "@/components/marketing/reveal";

export interface HowItWorksStep {
  number: string;
  title: string;
  body: string;
  detail: string;
  icon: LucideIcon;
}

/**
 * The four steps of a VisaDrive application. These describe how the platform
 * works — they deliberately make no claim about fees, timelines or outcomes,
 * both of which are the authorities' to decide.
 */
export const HOW_IT_WORKS_STEPS: HowItWorksStep[] = [
  {
    number: "01",
    title: "Choose Your Destination",
    body: "Pick the country you are travelling to and the visa type that matches your trip.",
    detail:
      "Each visa shows what it covers, what we do for you and what the catalogue records about it. Where a fee or a timeline has not been verified against the official source, we say so rather than guess.",
    icon: MapPinned,
  },
  {
    number: "02",
    title: "Complete Your Booking",
    body: "Fill in your details once. We check the form before anything is submitted.",
    detail:
      "Your progress is saved as you go, so you can stop and come back. Our team reviews what you have entered and tells you plainly if something needs changing.",
    icon: FileText,
  },
  {
    number: "03",
    title: "Upload Your Documents",
    body: "Send us your documents securely against a checklist built for your visa.",
    detail:
      "Documents are stored privately and are only ever opened by the team handling your application. Every document is reviewed before submission so avoidable errors are caught early.",
    icon: Upload,
  },
  {
    number: "04",
    title: "Track Your Booking",
    body: "Follow every stage from your dashboard, with updates recorded in one place.",
    detail:
      "You can see exactly where your application stands and message your assigned team. We will tell you what has happened and what is next, without promising an outcome we do not control.",
    icon: Radar,
  },
];

/**
 * Compact summary of the four steps, for embedding on other pages. The longer
 * treatment — with the detail paragraph for each step — is `HowItWorksSteps`,
 * which the /how-it-works page uses.
 */
export function HowItWorks({
  withCta = true,
}: {
  /** Kept for call-site compatibility; the layout has one ground. */
  tone?: SectionTone;
  withCta?: boolean;
}) {
  return (
    <section className="bg-surface py-16 md:py-28">
      <div className="container-page">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            Four steps, start to finish.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            We take the paperwork and the timing off your desk.
          </p>
        </Reveal>

        <ol className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_IT_WORKS_STEPS.map((step, index) => (
            <RevealItem as="li" key={step.number} index={index} className="flex">
              <div className="w-full rounded-3xl border border-border bg-card p-8">
                <step.icon className="size-6 text-foreground" aria-hidden />
                <h3 className="mt-5 text-lg font-semibold tracking-tight text-foreground">
                  {step.title}
                </h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
                  {step.body}
                </p>
              </div>
            </RevealItem>
          ))}
        </ol>

        {withCta && (
          <Reveal className="mt-10 text-center">
            <Link
              href="/how-it-works"
              className="inline-flex items-center gap-0.5 rounded-sm text-sm font-medium text-brand focus-brand"
            >
              Read the detail
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </Reveal>
        )}
      </div>
    </section>
  );
}

/**
 * The four steps as a short list of cards: icon, title and the one-line body.
 * The longer `detail` paragraph stays in the data for other callers.
 */
export function HowItWorksSteps() {
  return (
    <ol className="grid gap-5 sm:grid-cols-2">
      {HOW_IT_WORKS_STEPS.map((step, index) => (
        <RevealItem as="li" key={step.number} index={index} className="flex">
          <div className="w-full rounded-3xl border border-border bg-card p-8">
            <step.icon className="size-6 text-foreground" aria-hidden />
            <h3 className="mt-5 text-xl font-semibold tracking-tight text-foreground">
              {step.title}
            </h3>
            <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
              {step.body}
            </p>
          </div>
        </RevealItem>
      ))}
    </ol>
  );
}
