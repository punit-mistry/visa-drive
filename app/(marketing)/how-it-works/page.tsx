import type { Metadata } from "next";

import { BookingWalkthrough } from "@/components/marketing/booking-walkthrough";
import { FaqSection } from "@/components/marketing/faq-section";
import { FinalCta } from "@/components/marketing/final-cta";
import { HowItWorksSteps } from "@/components/marketing/how-it-works";
import { PrinciplesEditorial } from "@/components/marketing/principles-editorial";
import { Reveal } from "@/components/marketing/reveal";
import { LEGAL } from "@/lib/constants/site";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Choose your destination, complete your application, upload your documents and track progress — the four stages of a VisaDrive application, explained.",
  alternates: { canonical: "/how-it-works" },
};

/** The statements the site can never make for the authorities. Verbatim. */
const NOT_IN_OUR_HANDS = [
  LEGAL.noGuarantee,
  LEGAL.appointmentAvailability,
  LEGAL.governmentFeesSeparate,
  LEGAL.accuracyObligation,
] as const;

export default function HowItWorksPage() {
  return (
    <>
      <h1 className="sr-only">How it works</h1>
      <div className="pt-16 md:pt-24">
        <BookingWalkthrough />
      </div>

      <section className="bg-surface py-20 md:py-28">
        <div className="container-page">
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              Four stages, start to finish.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
              What we do, and what we need from you.
            </p>
          </Reveal>
          <div className="mt-14">
            <HowItWorksSteps />
          </div>

          <Reveal className="mx-auto mt-16 max-w-2xl">
            <h3 className="text-center text-2xl font-semibold tracking-tight text-foreground">
              What is not in our hands
            </h3>
            <ul className="mt-6 space-y-3">
              {NOT_IN_OUR_HANDS.map((statement) => (
                <li
                  key={statement}
                  className="rounded-3xl border border-border bg-card px-6 py-5 text-[15px] leading-relaxed text-muted-foreground"
                >
                  {statement}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>

      <PrinciplesEditorial tone="background" />

      <FaqSection
        scope="global"
        title="Questions about the process"
        description="What people usually ask before they begin."
      />

      <FinalCta />
    </>
  );
}
