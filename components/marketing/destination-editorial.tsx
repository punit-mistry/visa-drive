"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { ArrowRight, ChevronRight, Globe } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type {
  CatalogueProduct,
  PublishedDestination,
} from "@/components/marketing/catalogue";
import { CountryFlag } from "@/components/shared/country-flag";
import { ToneBadge } from "@/components/shared/status-badge";
import { CountryImage } from "@/components/marketing/country-image";
import { RevealItem, Reveal } from "@/components/marketing/reveal";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/states";
import { formatMoney } from "@/lib/helpers/pricing";

/**
 * Destinations: a uniform grid of hairline cards. Name, and a starting price
 * only when an admin has configured one — nothing is printed otherwise.
 */
export function DestinationEditorial({ limit = 6 }: { limit?: number }) {
  const destinations = useQuery(api.destinations.listPublished, { limit }) as
    | PublishedDestination[]
    | undefined;

  // The lead country (the US, as the server orders it) gets the large card.
  const lead = destinations?.find(
    (d) => d.countryCode.toUpperCase() === "US",
  );
  const others = (destinations ?? []).filter((d) => d !== lead);

  return (
    <section id="destinations" className="bg-surface py-16 md:py-32">
      <div className="container-page">
        <Reveal className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-eyebrow">Destinations</p>
            <h2 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              Where will you go next?
            </h2>
          </div>
          <Link
            href="/destinations"
            className="focus-brand inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-foreground transition-colors hover:text-brand"
          >
            All destinations
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </Reveal>

        <div className="mt-12 sm:mt-16">
          {destinations === undefined ? (
            <div
              className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
              aria-busy
              aria-label="Loading destinations"
            >
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-64 rounded-3xl" />
              ))}
            </div>
          ) : destinations.length === 0 ? (
            <EmptyState
              icon={Globe}
              title="Destinations are being added"
              description="Our visa catalogue is not published yet. Tell us where you are travelling and we will come back to you with the options."
              action={
                <Button asChild>
                  <Link href="/contact">Talk to an expert</Link>
                </Button>
              }
            />
          ) : (
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {lead && (
                <RevealItem as="li" index={0} className="sm:col-span-2">
                  <FeaturedCard destination={lead} />
                </RevealItem>
              )}
              {others.map((destination, index) => (
                <RevealItem key={destination._id} as="li" index={index + 1}>
                  <DestinationCard destination={destination} priority={index < 3} />
                </RevealItem>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * The lead destination, large. "Most booked" is the client's own statement of
 * where most bookings come from, so it carries no number. The visa types come
 * from the live catalogue; with exactly one, the CTA goes straight to it.
 */
function FeaturedCard({ destination }: { destination: PublishedDestination }) {
  const detail = useQuery(api.destinations.getBySlug, {
    slug: destination.slug,
  }) as { products: CatalogueProduct[] } | null | undefined;

  const products = detail?.products ?? [];
  const href =
    products.length === 1
      ? `/destinations/${destination.slug}/${products[0].slug}`
      : `/destinations/${destination.slug}`;

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-brand/30 bg-card transition-shadow duration-300 hover:elev-md sm:flex-row motion-reduce:transition-none has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-2 has-[a:focus-visible]:ring-offset-background">
      <CountryImage
        src={destination.cardImageUrl}
        countryCode={destination.countryCode}
        flagEmoji={destination.flagEmoji}
        name={destination.name}
        priority
        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
        className="h-52 w-full sm:h-auto sm:min-h-72 sm:w-1/2"
      />
      <div className="flex flex-1 flex-col justify-center gap-4 p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <CountryFlag
            countryCode={destination.countryCode}
            name=""
            size="md"
          />
          <ToneBadge label="Most booked" tone="success" size="sm" />
        </div>
        <h3 className="text-3xl font-semibold tracking-tight text-foreground">
          {destination.name}
        </h3>
        {products.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {products.map((p) => p.name).join(" · ")}
          </p>
        )}
        <div>
          <Button asChild size="lg" className="focus-brand rounded-full">
            <Link
              href={href}
              className="after:absolute after:inset-0 after:content-['']"
            >
              Book US visa appointment
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
    </article>
  );
}

function DestinationCard({
  destination,
  priority,
}: {
  destination: PublishedDestination;
  priority: boolean;
}) {
  const price =
    typeof destination.startingPrice === "number" && destination.startingPrice > 0
      ? destination.startingPrice
      : null;

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-border bg-card transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:elev-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-2 has-[a:focus-visible]:ring-offset-background">
      <CountryImage
        src={destination.cardImageUrl}
        countryCode={destination.countryCode}
        flagEmoji={destination.flagEmoji}
        name={destination.name}
        priority={priority}
        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
        className="h-44 w-full"
      />
      <div className="flex items-center justify-between gap-3 p-5">
        <div className="flex min-w-0 items-center gap-3">
          <CountryFlag
            countryCode={destination.countryCode}
            name=""
            size="sm"
          />
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold text-foreground">
              <Link
                href={`/destinations/${destination.slug}`}
                className="outline-none after:absolute after:inset-0 after:content-['']"
              >
                {destination.name}
              </Link>
            </h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {[
                destination.productCount > 0
                  ? `${destination.productCount} visa type${destination.productCount === 1 ? "" : "s"}`
                  : null,
                price !== null
                  ? `From ${formatMoney(price, destination.currency, "en-IN", {
                      hideDecimals: true,
                    })}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        <ArrowRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-brand"
          aria-hidden
        />
      </div>
    </article>
  );
}
