import type { Metadata } from "next";

import { FaqSection } from "@/components/marketing/faq-section";
import { FinalCta } from "@/components/marketing/final-cta";
import { LegalNotes } from "@/components/marketing/legal-notes";
import { PageHero } from "@/components/marketing/page-hero";
import { ServicesSection } from "@/components/marketing/services-section";
import { EXISTING_SERVICES } from "@/lib/constants/site";

export const metadata: Metadata = {
  title: "Visa services",
  description: `DS-160 form filling, express appointment assistance, interview guidance, Dropbox renewal support and appointment re-scheduling from VisaDrive, a private visa consultancy in Mumbai.`,
  alternates: { canonical: "/services" },
};

export default function ServicesPage() {
  return (
    <>
      <PageHero
        eyebrow="Services"
        title="What VisaDrive actually does."
        description={`${EXISTING_SERVICES.length} services, built around the parts of a visa application that most often go wrong.`}
      />

      <ServicesSection showIntro={false} tone="surface" />

      <section className="bg-background py-16 sm:py-20">
        <div className="container-page">
          <LegalNotes
            title="What we can and cannot promise"
            keys={[
              "notAffiliated",
              "noGuarantee",
              "appointmentAvailability",
              "noAdvancePayment",
              "governmentFeesSeparate",
            ]}
          />
        </div>
      </section>

      <FaqSection
        scope="global"
        tone="surface"
        title="About our services"
        description="Questions people ask before booking one of our services."
      />

      <FinalCta
        title="Ready to plan your next journey?"
        description="Tell us what you need and we will say plainly how we can help — and when we cannot."
        primaryHref="/contact"
        primaryLabel="Talk to an expert"
        secondaryHref="/destinations"
        secondaryLabel="Browse destinations"
      />
    </>
  );
}
