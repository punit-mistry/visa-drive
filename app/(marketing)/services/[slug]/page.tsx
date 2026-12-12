import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Crumbs } from "@/components/marketing/crumbs";
import { FinalCta } from "@/components/marketing/final-cta";
import { LegalNotes } from "@/components/marketing/legal-notes";
import { FadeIn, Reveal, RevealItem } from "@/components/marketing/reveal";
import { ServiceIndexList } from "@/components/marketing/services-section";
import {
  MARKETING_SERVICES,
  SERVICE_SLUGS,
  serviceBySlug,
} from "@/components/marketing/services";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { Button } from "@/components/ui/button";

export function generateStaticParams() {
  return SERVICE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const service = serviceBySlug(slug);

  if (!service) {
    return { title: "Service not found" };
  }

  return {
    title: service.name,
    description: service.summary,
    alternates: { canonical: `/services/${service.slug}` },
  };
}

export default async function ServicePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const service = serviceBySlug(slug);

  if (!service) notFound();

  const others = MARKETING_SERVICES.filter((item) => item.key !== service.key);

  return (
    <>
      <section className="bg-background pb-16 pt-20 md:pb-20 md:pt-28">
        <div className="container-page">
          <Crumbs
            className="[&>ol]:justify-center"
            items={[
              { label: "Services", href: "/services" },
              { label: service.name },
            ]}
          />

          <FadeIn className="mx-auto mt-12 max-w-3xl text-center">
            <h1 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              {service.name}
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">
              {service.summary}
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button
                asChild
                size="lg"
                className="h-12 rounded-full px-8 text-[15px] font-semibold"
              >
                <Link
                  href={`/contact?service=${encodeURIComponent(service.name)}`}
                >
                  Enquire about this service
                </Link>
              </Button>
              <WhatsAppButton
                variant="inline"
                className="h-12 rounded-full px-6 text-[15px]"
                label="Ask on WhatsApp"
                message={`Hi VisaDrive, I would like help with ${service.name}.`}
              />
            </div>
          </FadeIn>
        </div>
      </section>

      {/* The client's own LEGAL statements for this service, verbatim. */}
      <section className="bg-surface py-20 md:py-28">
        <div className="container-page">
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Good to know
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
              VisaDrive&rsquo;s own terms for this service.
            </p>
          </Reveal>

          <ul className="mx-auto mt-12 max-w-2xl space-y-4">
            {service.disclaimers.map((statement, index) => (
              <RevealItem
                as="li"
                key={statement}
                index={index}
                className="rounded-3xl border border-border bg-card p-6 text-[15px] leading-relaxed text-muted-foreground"
              >
                {statement}
              </RevealItem>
            ))}
          </ul>
          <LegalNotes
            className="mx-auto mt-8 max-w-2xl"
            title="Also worth knowing"
            keys={["notAffiliated"]}
          />
        </div>
      </section>

      <section className="bg-background py-20 md:py-28">
        <div className="container-page">
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Other services
            </h2>
          </Reveal>
          <ServiceIndexList services={others} className="mt-12" />
        </div>
      </section>

      <FinalCta
        title="Ready to plan your next journey?"
        description="Start your booking online, or tell us about your case and we will come back to you."
        primaryHref="/destinations"
        primaryLabel="Start your booking"
        secondaryHref={`/contact?service=${encodeURIComponent(service.name)}`}
        secondaryLabel="Talk to an expert"
      />
    </>
  );
}
