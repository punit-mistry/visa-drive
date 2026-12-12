import type { Metadata } from "next";

import { ContactDetails } from "@/components/marketing/contact-details";
import { LegalNotes } from "@/components/marketing/legal-notes";
import { PageHero } from "@/components/marketing/page-hero";
import { PrinciplesEditorial } from "@/components/marketing/principles-editorial";
import { Reveal } from "@/components/marketing/reveal";
import { SITE } from "@/lib/constants/site";

export const metadata: Metadata = {
  title: "About VisaDrive",
  description: `${SITE.shortDescription} ${SITE.mission}`,
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow="About"
        title="A small team that reads your case."
        description={SITE.shortDescription}
      />

      {/* The short story. */}
      <section className="bg-surface py-20 md:py-28">
        <div className="container-page">
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {SITE.mission}
            </h2>
            <p className="mt-6 text-lg leading-relaxed text-muted-foreground">
              Visa marketing is full of promises nobody can keep. We do not
              make them. What we can promise is the part that is ours: a
              complete, accurate application, documents checked before they go
              anywhere, and a straight answer whenever you ask where things
              stand.
            </p>
            <p className="mt-6 text-sm text-muted-foreground">
              Founded by{" "}
              <span className="font-medium text-foreground">{SITE.founder}</span>
              , based in {SITE.address.locality}, {SITE.address.city}.
            </p>
          </Reveal>
          <LegalNotes
            className="mx-auto mt-12 max-w-2xl"
            title="In our own words"
            keys={["notAffiliated", "noGuarantee"]}
          />
        </div>
      </section>

      <PrinciplesEditorial tone="background" />

      {/* Contact block. */}
      <section className="bg-surface py-20 md:py-28">
        <div className="container-page">
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Find us
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
              Call, email or message us on WhatsApp, whichever is easiest.
            </p>
          </Reveal>
          <Reveal className="mx-auto mt-10 max-w-xl" delay={0.06}>
            <ContactDetails layout="rows" />
          </Reveal>
        </div>
      </section>
    </>
  );
}
