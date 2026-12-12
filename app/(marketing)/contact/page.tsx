import type { Metadata } from "next";
import { Suspense } from "react";

import { ContactDetails } from "@/components/marketing/contact-details";
import { EnquiryForm } from "@/components/marketing/enquiry-form";
import { FaqSection } from "@/components/marketing/faq-section";
import { LegalNotes } from "@/components/marketing/legal-notes";
import { PageHero } from "@/components/marketing/page-hero";
import { Reveal } from "@/components/marketing/reveal";
import { Skeleton } from "@/components/ui/skeleton";
import { SITE } from "@/lib/constants/site";

export const metadata: Metadata = {
  title: "Contact VisaDrive",
  description: `Talk to VisaDrive about your visa application. ${SITE.address.short}. Send an enquiry and we will come back to you with a reference number.`,
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <>
      <PageHero
        eyebrow="Contact"
        title="Talk to an expert."
        description="Tell us about your trip. We will say what is involved and what we can do."
      />

      <section className="bg-surface py-20 md:py-28">
        <div className="container-page grid gap-10 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-7">
            {/* The form reads prefill values out of the URL, so it is dynamic
                and gets its own boundary. */}
            <Suspense fallback={<FormSkeleton />}>
              <EnquiryForm />
            </Suspense>
          </div>

          <aside className="lg:col-span-5">
            <Reveal>
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                Prefer to talk?
              </h2>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
                If it is urgent, calling or messaging is faster than the form.
              </p>
              <ContactDetails className="mt-6" layout="rows" />

              <LegalNotes
                className="mt-10"
                title="Before you write"
                keys={[
                  "notAffiliated",
                  "noGuarantee",
                  "noAdvancePayment",
                  "dataNotSold",
                ]}
              />
            </Reveal>
          </aside>
        </div>
      </section>

      <FaqSection
        scope="global"
        title="Might already be answered"
        description="A few of the questions we are asked most often."
      />
    </>
  );
}

function FormSkeleton() {
  return (
    <div className="rounded-3xl border border-border bg-card p-6 sm:p-10">
      <div className="grid gap-5 sm:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
        <div className="space-y-2 sm:col-span-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
      <Skeleton className="mt-6 h-10 w-40" />
    </div>
  );
}
