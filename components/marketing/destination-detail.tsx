"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { ChevronRight, ExternalLink, Globe } from "lucide-react";

import { api } from "@/convex/_generated/api";
import {
  fastestProcessingTime,
  longestValidity,
  type CatalogueProduct,
} from "@/components/marketing/catalogue";
import { CountryImage } from "@/components/marketing/country-image";
import { Crumbs } from "@/components/marketing/crumbs";
import { LegalNotes } from "@/components/marketing/legal-notes";
import { FadeIn, Reveal, RevealItem } from "@/components/marketing/reveal";
import { VisaProductCard } from "@/components/marketing/visa-product-card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/states";
import { DemoContentBadge } from "@/components/shared/status-badge";
import { formatDate } from "@/lib/helpers/format";
import { formatMoney } from "@/lib/helpers/pricing";
import { cn } from "@/lib/utils";

interface DestinationDetailData {
  _id: string;
  slug: string;
  name: string;
  countryCode: string;
  flagEmoji: string;
  region?: string;
  tagline?: string;
  summary: string;
  description?: string;
  heroImageUrl?: string;
  cardImageUrl?: string;
  currency: string;
  highlights: string[];
  travelNotes?: string;
  officialSourceUrl?: string;
  lastVerifiedAt?: number;
  isPreview: boolean;
  productCount: number;
  startingPrice: number | null;
  products: CatalogueProduct[];
  faqs: Array<{ _id: string; question: string; answer: string }>;
}

/**
 * Breadcrumbs for the light hero. Kept under the old export name because the
 * visa product page imports it.
 */
export function DarkCrumbs({
  items,
}: {
  items: Array<{ label: string; href?: string }>;
}) {
  return <Crumbs items={items} />;
}

/**
 * One country, laid out as a feature.
 *
 * A light hero (flag, name, one line), a fact strip, then the visa products
 * as large cards, on the same grounds as the homepage. Everything on it comes
 * from `destinations.getBySlug` — summary, highlights, travel notes, products
 * and FAQs. Fields the admin has left blank are omitted entirely rather than
 * filled in, including the fact strip under the headline: each figure there
 * is derived from the published products or omitted.
 */
export function DestinationDetail({ slug }: { slug: string }) {
  const destination = useQuery(api.destinations.getBySlug, { slug }) as
    | DestinationDetailData
    | null
    | undefined;

  if (destination === undefined) return <DestinationSkeleton />;

  if (destination === null) {
    return (
      <section className="bg-background py-16 md:py-28">
        <div className="container-page">
          <EmptyState
          icon={Globe}
          title="We could not find that destination"
          description="It may have been renamed, or it is not published yet."
          action={
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild className="rounded-full">
                <Link href="/destinations">Browse destinations</Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full">
                <Link href="/contact">Ask us about this country</Link>
              </Button>
            </div>
          }
          />
        </div>
      </section>
    );
  }

  const hasDemoContent = destination.products.some((p) => p.isDemoContent);
  const processing = fastestProcessingTime(destination.products);
  const validity = longestValidity(destination.products);
  const startingPrice =
    typeof destination.startingPrice === "number" && destination.startingPrice > 0
      ? destination.startingPrice
      : null;

  const facts: Array<{ label: string; value: string; demo?: boolean }> = [];
  if (destination.productCount > 0) {
    facts.push({ label: "Visa options", value: String(destination.productCount) });
  }
  if (startingPrice !== null) {
    facts.push({
      label: "Starting from",
      value: formatMoney(startingPrice, destination.currency, "en-IN", {
        hideDecimals: true,
      }),
      demo: hasDemoContent,
    });
  }
  if (processing) facts.push({ label: "Fastest processing", value: processing });
  if (validity) facts.push({ label: "Longest validity", value: validity });

  const contactHref = `/contact?destination=${encodeURIComponent(destination.name)}`;

  return (
    <>
      {destination.isPreview && (
        <div className="border-b border-warning/25 bg-warning-soft">
          <div className="container-wide py-2.5 text-sm font-medium text-warning">
            Draft preview — this destination is not published and is visible to
            staff only.
          </div>
        </div>
      )}

      {/* ------------------------------- hero ------------------------------- */}
      <section className="bg-background pb-16 pt-8 sm:pb-20">
        <div className="container-page">
          <Crumbs
            items={[
              { label: "Destinations", href: "/destinations" },
              { label: destination.name },
            ]}
          />

          <FadeIn className="mx-auto mt-10 flex max-w-3xl flex-col items-center text-center sm:mt-14">
            <span aria-hidden className="text-7xl leading-none sm:text-8xl">
              {destination.flagEmoji}
            </span>
            <p className="text-eyebrow mt-6">{destination.region ?? "Destination"}</p>
            <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              {destination.name} visas
            </h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground">
              {destination.tagline ?? destination.summary}
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" className="h-12 rounded-full px-7 text-[15px] font-semibold">
                <a href="#visa-options">See visa options</a>
              </Button>
              <Link
                href={contactHref}
                className="inline-flex h-12 items-center justify-center gap-0.5 rounded-full px-4 text-[15px] font-medium text-brand focus-brand hover:underline"
              >
                Ask about {destination.name}
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            </div>
          </FadeIn>

          {(destination.heroImageUrl ?? destination.cardImageUrl) && (
            <FadeIn delay={0.1} className="mt-12 sm:mt-16">
              <CountryImage
                src={destination.heroImageUrl ?? destination.cardImageUrl}
                countryCode={destination.countryCode}
                flagEmoji={destination.flagEmoji}
                name={destination.name}
                priority
                sizes="(max-width: 1200px) 100vw, 1200px"
                className="aspect-[16/9] w-full rounded-3xl border border-border sm:aspect-[21/9]"
              />
            </FadeIn>
          )}

          {facts.length > 0 && (
            <dl className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-border bg-border sm:mt-12 sm:grid-cols-4">
              {facts.map((fact) => (
                <div key={fact.label} className="bg-card p-5 sm:p-6">
                  <dt className="text-sm text-muted-foreground">{fact.label}</dt>
                  <dd className="mt-2">
                    <span className="block text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                      {fact.value}
                    </span>
                    {fact.demo && <DemoContentBadge className="mt-2" />}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      {/* ------------------------ about + highlights ------------------------ */}
      {(destination.highlights.length > 0 || destination.description) && (
        <section className="bg-surface py-16 md:py-28">
          <div className="container-page">
            {destination.description && (
              <Reveal className="grid gap-8 lg:grid-cols-12 lg:gap-16">
                <div className="lg:col-span-5">
                  <p className="text-eyebrow">The destination</p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                    About travelling to {destination.name}
                  </h2>
                </div>
                <p className="max-w-2xl whitespace-pre-line text-base leading-relaxed text-muted-foreground sm:text-lg lg:col-span-7">
                  {destination.description}
                </p>
              </Reveal>
            )}

            {destination.highlights.length > 0 && (
              <Reveal
                className={cn(
                  "grid gap-8 lg:grid-cols-12 lg:gap-16",
                  destination.description &&
                    "mt-16 border-t border-border pt-16 lg:mt-24 lg:pt-24",
                )}
              >
                <div className="lg:col-span-5">
                  <p className="text-eyebrow">Highlights</p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Good to know</h2>
                </div>
                <ul className="divide-y divide-border border-y border-border lg:col-span-7">
                  {destination.highlights.map((highlight, index) => (
                    <li key={highlight} className="flex items-baseline gap-5 py-5 sm:gap-8">
                      <span
                        aria-hidden
                        className="w-8 shrink-0 text-xl font-semibold text-muted-foreground"
                      >
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="text-base leading-relaxed text-foreground">
                        {highlight}
                      </span>
                    </li>
                  ))}
                </ul>
              </Reveal>
            )}
          </div>
        </section>
      )}

      {/* --------------------------- visa products --------------------------- */}
      <section id="visa-options" className="scroll-mt-24 bg-background py-16 md:py-28">
        <div className="container-page">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-eyebrow">Visa options</p>
            <h2 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              What you can apply for
            </h2>
          </Reveal>

          <div className="mt-14">
            {destination.products.length === 0 ? (
              <Reveal>
                <EmptyState
                  icon={Globe}
                  title="No visa types are published for this destination yet"
                  description="We may still be able to help with your application. Tell us about your trip and we will come back to you."
                  action={
                    <Button asChild className="rounded-full">
                      <Link href={contactHref}>Ask about {destination.name}</Link>
                    </Button>
                  }
                />
              </Reveal>
            ) : (
              <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                {destination.products.map((product, index) => (
                  <RevealItem
                    as="li"
                    key={product._id}
                    index={index}
                    className="h-full"
                  >
                    <VisaProductCard product={product} />
                  </RevealItem>
                ))}
              </ul>
            )}
          </div>

          {destination.travelNotes && (
            <Reveal className="mt-16 grid gap-6 border-t border-border pt-12 lg:mt-24 lg:grid-cols-12 lg:gap-16 lg:pt-16">
              <div className="lg:col-span-5">
                <p className="text-eyebrow">Before you travel</p>
                <h3 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">Travel notes</h3>
              </div>
              <p className="max-w-2xl whitespace-pre-line text-base leading-relaxed text-muted-foreground lg:col-span-7">
                {destination.travelNotes}
              </p>
            </Reveal>
          )}

          {destination.officialSourceUrl && (
            <Reveal>
              <p className="mt-10 break-words text-sm text-muted-foreground">
                Official source:{" "}
                <a
                  href={destination.officialSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link-rule rounded-sm font-medium text-brand focus-brand"
                >
                  {destination.officialSourceUrl}
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                </a>
                {destination.lastVerifiedAt && (
                  <span> · last checked {formatDate(destination.lastVerifiedAt)}</span>
                )}
              </p>
            </Reveal>
          )}
        </div>
      </section>

      {/* -------------------------------- FAQs ------------------------------- */}
      {destination.faqs.length > 0 && (
        <section className="bg-surface py-16 md:py-28">
          <div className="container-page grid gap-10 lg:grid-cols-12 lg:gap-16">
            <Reveal className="lg:col-span-5">
              <p className="text-eyebrow">FAQ</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                {destination.name} questions
              </h2>
            </Reveal>
            <Reveal className="lg:col-span-7" delay={0.08}>
              <Accordion
                type="single"
                collapsible
                className="border-t border-border"
              >
                {destination.faqs.map((faq) => (
                  <AccordionItem key={faq._id} value={faq._id}>
                    <AccordionTrigger className="py-6 text-left text-base font-medium hover:no-underline sm:text-lg">
                      {faq.question}
                    </AccordionTrigger>
                    <AccordionContent className="max-w-prose whitespace-pre-line text-base leading-relaxed text-muted-foreground">
                      {faq.answer}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </Reveal>
          </div>
        </section>
      )}

      <section className="border-t border-border bg-background py-14 sm:py-16">
        <div className="container-page">
          <LegalNotes keys={["notAffiliated", "noGuarantee", "governmentFeesSeparate"]} />
        </div>
      </section>
    </>
  );
}

function DestinationSkeleton() {
  return (
    <>
      <section className="bg-background pb-16 pt-8" aria-busy aria-label="Loading destination">
        <div className="container-page">
          <Skeleton className="h-4 w-48" />
          <div className="mx-auto mt-14 flex max-w-3xl flex-col items-center">
            <Skeleton className="size-20 rounded-full" />
            <Skeleton className="mt-6 h-14 w-full max-w-md" />
            <Skeleton className="mt-4 h-5 w-full max-w-sm" />
            <Skeleton className="mt-8 h-12 w-44 rounded-full" />
          </div>
        </div>
      </section>
      <section className="bg-surface py-16 md:py-28">
        <div className="container-page">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="min-h-[22rem] rounded-3xl" />
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
