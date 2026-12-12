"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { ChevronRight, Globe, Search, SearchX } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type {
  CatalogueProduct,
  PublishedDestination,
} from "@/components/marketing/catalogue";
import { CountryImage } from "@/components/marketing/country-image";
import { FadeIn, Reveal, RevealItem } from "@/components/marketing/reveal";
import { VisaDiscoveryForm } from "@/components/marketing/visa-discovery-form";
import { VisaProductCard } from "@/components/marketing/visa-product-card";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { countryName, TRAVEL_PURPOSES } from "@/lib/constants/countries";
import { formatDate, titleCase } from "@/lib/helpers/format";
import { cn } from "@/lib/utils";

interface DiscoveryResult extends CatalogueProduct {
  meetsTravelDate: boolean | null;
  destination: {
    _id: string;
    slug: string;
    name: string;
    flagEmoji: string;
    countryCode: string;
  };
}

/**
 * The destinations surface, in two modes.
 *
 * With discovery parameters in the URL it renders the result of
 * `visaProducts.searchForDiscovery` for that search; without them it renders
 * the full published catalogue. Keeping the search in the URL means a result
 * set is shareable and the back button does the obvious thing.
 *
 * Both modes open on the same light hero and alternate onto the surface
 * ground, matching the homepage.
 */
export function DestinationsBrowser() {
  const params = useSearchParams();

  const toCountry = params.get("to") ?? undefined;
  const fromCountry = params.get("from") ?? undefined;
  const purpose = params.get("purpose") ?? undefined;
  const dateParam = params.get("date") ?? undefined;

  const travelDate = useMemo(() => {
    if (!dateParam) return undefined;
    const parsed = Date.parse(`${dateParam}T00:00:00`);
    return Number.isNaN(parsed) ? undefined : parsed;
  }, [dateParam]);

  const isSearch = Boolean(toCountry);

  return isSearch ? (
    <DiscoveryResults
      toCountry={toCountry!}
      fromCountry={fromCountry}
      purpose={purpose}
      travelDate={travelDate}
    />
  ) : (
    <DestinationGrid />
  );
}

/* -------------------------------------------------------------------------- */
/*                               search results                               */
/* -------------------------------------------------------------------------- */

function DiscoveryResults({
  toCountry,
  fromCountry,
  purpose,
  travelDate,
}: {
  toCountry: string;
  fromCountry?: string;
  purpose?: string;
  travelDate?: number;
}) {
  const search = useQuery(api.visaProducts.searchForDiscovery, {
    toCountry,
    ...(fromCountry ? { fromCountry } : {}),
    ...(purpose ? { purpose } : {}),
    ...(travelDate ? { travelDate } : {}),
  }) as
    | {
        matchedDestinations: number;
        resolvedCategory: string | null;
        results: DiscoveryResult[];
      }
    | undefined;

  const grouped = useMemo(() => {
    if (!search) return [];
    const map = new Map<string, { destination: DiscoveryResult["destination"]; products: DiscoveryResult[] }>();
    for (const result of search.results) {
      const key = result.destination.slug;
      if (!map.has(key)) {
        map.set(key, { destination: result.destination, products: [] });
      }
      map.get(key)!.products.push(result);
    }
    return [...map.values()];
  }, [search]);

  // Prefer the destination's real name over the slug once the query resolves,
  // so the heading reads "Visas for United Arab Emirates", not the URL.
  const headingName =
    grouped[0]?.destination.name ?? titleCase(toCountry.replace(/-/g, " "));

  const purposeLabel = TRAVEL_PURPOSES.find((p) => p.value === purpose)?.label;

  return (
    <>
      <section className="bg-background pb-16 pt-16 sm:pt-24 md:pb-20">
        <div className="container-page">
          <FadeIn className="mx-auto max-w-3xl text-center">
            <p className="text-eyebrow">Your search</p>
            <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              Visas for {headingName}
            </h1>
            <p className="mt-4 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-lg text-muted-foreground">
              {fromCountry && <span>Travelling from {countryName(fromCountry)}</span>}
              {travelDate && (
                <>
                  <span aria-hidden>·</span>
                  <span>Around {formatDate(travelDate)}</span>
                </>
              )}
              {purposeLabel && (
                <>
                  <span aria-hidden>·</span>
                  <span>{purposeLabel}</span>
                </>
              )}
            </p>
          </FadeIn>

          <FadeIn delay={0.12} className="mx-auto mt-10 max-w-5xl">
            <VisaDiscoveryForm
              variant="compact"
              defaultValues={{
                fromCountry: fromCountry ?? "IN",
                toCountry,
                purpose: purpose as never,
                travelDate,
              }}
            />
          </FadeIn>
        </div>
      </section>

      <section className="bg-surface py-16 md:py-28">
        <div className="container-page">
          {search === undefined ? (
            <ProductGridSkeleton />
          ) : search.results.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No visas matched that search"
              description="We may still be able to help — the catalogue only lists what we have published so far."
              action={
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Button asChild className="rounded-full">
                    <Link href="/contact">Ask us about this trip</Link>
                  </Button>
                  <Button asChild variant="outline" className="rounded-full">
                    <Link href="/destinations">Browse all destinations</Link>
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-16 lg:space-y-24">
              {grouped.map((group, groupIndex) => (
                <div
                  key={group.destination.slug}
                  className={cn(
                    groupIndex > 0 && "border-t border-border pt-16 lg:pt-24",
                  )}
                >
                  <Reveal className="flex flex-wrap items-end justify-between gap-5">
                    <div>
                      <p className="text-eyebrow">
                        {group.products.length}{" "}
                        {group.products.length === 1 ? "visa" : "visas"}
                      </p>
                      <h2 className="mt-3 flex items-center gap-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        <span aria-hidden className="text-[0.8em] leading-none">
                          {group.destination.flagEmoji}
                        </span>
                        {group.destination.name}
                      </h2>
                    </div>
                    <Link
                      href={`/destinations/${group.destination.slug}`}
                      className="inline-flex items-center gap-0.5 rounded-sm text-base font-medium text-brand focus-brand hover:underline"
                    >
                      About {group.destination.name}
                      <ChevronRight className="size-4" aria-hidden />
                    </Link>
                  </Reveal>

                  <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                    {group.products.map((product, index) => (
                      <RevealItem
                        as="li"
                        key={product._id}
                        index={index}
                        className="h-full"
                      >
                        <VisaProductCard
                          product={product}
                          meetsTravelDate={product.meetsTravelDate}
                        />
                      </RevealItem>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*                               full catalogue                               */
/* -------------------------------------------------------------------------- */

function DestinationGrid() {
  const destinations = useQuery(api.destinations.listPublished, {}) as
    | PublishedDestination[]
    | undefined;
  const [filter, setFilter] = useState("");
  const [region, setRegion] = useState<string>("all");

  // Region chips come from the catalogue itself, so a region only appears
  // once a published destination actually belongs to it.
  const regions = useMemo(() => {
    if (!destinations) return [];
    return [...new Set(destinations.map((d) => d.region).filter(Boolean))].sort() as string[];
  }, [destinations]);

  const visible = useMemo(() => {
    if (!destinations) return undefined;
    const term = filter.trim().toLowerCase();
    return destinations.filter((destination) => {
      if (region !== "all" && destination.region !== region) return false;
      if (!term) return true;
      return (
        destination.name.toLowerCase().includes(term) ||
        destination.countryCode.toLowerCase() === term ||
        (destination.region ?? "").toLowerCase().includes(term)
      );
    });
  }, [destinations, filter, region]);

  const hasActiveFilter = filter.trim().length > 0 || region !== "all";

  return (
    <>
      <section className="bg-background pb-12 pt-16 sm:pt-24 md:pb-16">
        <div className="container-page">
          <FadeIn className="mx-auto flex max-w-3xl flex-col items-center text-center">
            <p className="text-eyebrow">Destinations</p>
            <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              Where do you want to go?
            </h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground">
              Every country below is one we handle end to end. Open a
              destination to see the visa types and what each involves.
            </p>

            <div className="mt-10 w-full max-w-xl">
              <label htmlFor="destination-filter" className="sr-only">
                Filter destinations
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  id="destination-filter"
                  type="search"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Search a country"
                  className="h-14 rounded-full bg-card pl-12 pr-5 text-base shadow-none"
                />
              </div>
            </div>

            {regions.length > 1 && (
              <div
                className="mt-5 flex flex-wrap justify-center gap-2"
                role="group"
                aria-label="Filter by region"
              >
                {["all", ...regions].map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={region === option}
                    onClick={() => setRegion(option)}
                    className={cn(
                      "rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-brand",
                      region === option
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                    )}
                  >
                    {option === "all" ? "All destinations" : option}
                  </button>
                ))}
              </div>
            )}
          </FadeIn>
        </div>
      </section>

      <section className="bg-surface py-16 md:py-28">
        <div className="container-page">
          {visible === undefined ? (
            <DestinationGridSkeleton />
          ) : visible.length === 0 ? (
            <Reveal>
              <EmptyState
                icon={destinations && destinations.length > 0 ? SearchX : Globe}
                title={
                  destinations && destinations.length > 0
                    ? "No destination matched that filter"
                    : "Destinations are being added"
                }
                description={
                  destinations && destinations.length > 0
                    ? "Try a different country name, or tell us where you are going."
                    : "Our visa catalogue is not published yet. Tell us where you are travelling and we will come back to you with the options."
                }
                action={
                  hasActiveFilter ? (
                    <Button
                      variant="outline"
                      className="rounded-full"
                      onClick={() => {
                        setFilter("");
                        setRegion("all");
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : (
                    <Button asChild className="rounded-full">
                      <Link href="/contact">Talk to an expert</Link>
                    </Button>
                  )
                }
              />
            </Reveal>
          ) : (
            <>
              <p className="sr-only" role="status" aria-live="polite">
                {visible.length} {visible.length === 1 ? "destination" : "destinations"}{" "}
                shown
              </p>
              <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                {visible.map((destination, index) => (
                  <RevealItem
                    as="li"
                    key={destination._id}
                    index={index}
                    className="h-full"
                  >
                    <DestinationTile
                      destination={destination}
                      priority={index < 3}
                    />
                  </RevealItem>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </>
  );
}

/**
 * One country: photograph on top, then name and a single meta line. The whole
 * tile is the link. The visa-type count is real catalogue data; nothing else
 * is claimed.
 */
function DestinationTile({
  destination,
  priority,
}: {
  destination: PublishedDestination;
  priority?: boolean;
}) {
  const count = destination.productCount;
  return (
    <Link
      href={`/destinations/${destination.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-3xl border border-border bg-card transition-colors hover:border-foreground/25 hover:elev-sm focus-brand"
    >
      <CountryImage
        src={destination.cardImageUrl}
        countryCode={destination.countryCode}
        flagEmoji={destination.flagEmoji}
        name={destination.name}
        priority={priority}
        className="aspect-[4/3] w-full"
      />
      <div className="flex items-center gap-4 p-5 sm:p-6">
        <span aria-hidden className="text-4xl leading-none">
          {destination.flagEmoji}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-xl font-semibold tracking-tight text-foreground">
            {destination.name}
          </h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {count > 0
              ? `${count} ${count === 1 ? "visa type" : "visa types"}`
              : "Ask us about this visa"}
          </p>
        </div>
        <ChevronRight
          className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden
        />
      </div>
    </Link>
  );
}

/* -------------------------------------------------------------------------- */
/*                                  skeletons                                 */
/* -------------------------------------------------------------------------- */

function DestinationGridSkeleton() {
  return (
    <div
      className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6"
      aria-busy
      aria-label="Loading destinations"
    >
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton
          key={i}
          className={cn(
            "min-h-[22rem] rounded-3xl",
          )}
        />
      ))}
    </div>
  );
}

function ProductGridSkeleton() {
  return (
    <div
      className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6"
      aria-busy
      aria-label="Loading visas"
    >
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="min-h-[22rem] rounded-3xl" />
      ))}
    </div>
  );
}
