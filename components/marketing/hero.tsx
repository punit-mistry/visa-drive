"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery } from "convex/react";
import {
  ChevronRight,
  CalendarCheck,
  ChevronsUpDown,
  FileCheck2,
  Search,
  ShieldCheck,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { PublishedDestination } from "@/components/marketing/catalogue";
import { HeroFlagBackdrop } from "@/components/marketing/hero-flag-backdrop";
import { FadeIn } from "@/components/marketing/reveal";
import { CountryFlag } from "@/components/shared/country-flag";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SITE } from "@/lib/constants/site";
import { cn } from "@/lib/utils";

/**
 * The opening frame: one sentence, one search.
 *
 * A visitor either knows where they are going — so the combobox is the whole
 * page — or does not, and "Browse all destinations" is one link away. No
 * photograph, no clip, no scrim: the type sits on paper and is legible by
 * construction.
 */

/** Three promises the rest of the site has to keep, and does. */
const ASSURANCES = [
  { icon: FileCheck2, label: "Documents checked by a specialist" },
  { icon: ShieldCheck, label: "Private, encrypted uploads" },
  { icon: CalendarCheck, label: "Pay only once your date is booked" },
];

/** Mirrors `LEAD_COUNTRY_CODE` in convex/lib/destinationOrder.ts. */
const isLead = (d: { countryCode: string }) =>
  d.countryCode.toUpperCase() === "US";

export function Hero() {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // `listPublished` leads with the United States for every surface at once.
  const destinations = useQuery(api.destinations.listPublished, {}) as
    | PublishedDestination[]
    | undefined;

  // Chips: the lead country (server-ordered first) plus whatever an admin has
  // flagged "popular" in the catalogue. Nothing is shown if neither exists.
  const popular = (destinations ?? [])
    .filter((d) => isLead(d) || d.isPopular)
    .slice(0, 6);

  const go = (slug: string) => {
    setOpen(false);
    router.push(`/destinations/${slug}`);
  };

  return (
    <section className="relative isolate overflow-hidden bg-background pt-20 pb-24 sm:pt-28 md:pb-32">
      <HeroFlagBackdrop />
      <div className="container-page relative">
        <FadeIn className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <p className="text-eyebrow">Visa appointments · Khar West, Mumbai</p>

          <h1 className="mt-5 text-balance text-5xl font-semibold tracking-tight text-foreground sm:text-6xl lg:text-7xl">
            Book your visa appointment.{" "}
            <span className="text-brand">We handle the rest.</span>
          </h1>

          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground sm:text-xl">
            {SITE.heroSubline}
          </p>

          <div className="mt-9 w-full max-w-xl">
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={open}
                  aria-label="Choose your destination"
                  className="focus-brand h-16 w-full justify-between rounded-full border-border-strong bg-card px-6 text-lg font-normal text-muted-foreground elev-sm hover:bg-card hover:text-foreground"
                >
                  <span className="flex items-center gap-3">
                    <Search className="size-4 shrink-0" aria-hidden />
                    Where are you travelling?
                  </span>
                  <ChevronsUpDown
                    className="size-4 shrink-0 opacity-50"
                    aria-hidden
                  />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="center"
                className="w-(--radix-popover-trigger-width) p-0"
              >
                <Command>
                  <CommandInput placeholder="Search destinations" />
                  <CommandList>
                    {destinations === undefined ? (
                      <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                        Loading destinations…
                      </p>
                    ) : (
                      <>
                        <CommandEmpty>No matching destination yet.</CommandEmpty>
                        <CommandGroup>
                          {destinations.map((destination) => (
                            <CommandItem
                              key={destination._id}
                              value={destination.name}
                              onSelect={() => go(destination.slug)}
                              className="gap-3 py-2.5"
                            >
                              <CountryFlag
                                countryCode={destination.countryCode}
                                name={destination.name}
                              />
                              {destination.name}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </>
                    )}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>

            <Link
              href="/destinations"
              className="focus-brand mt-4 inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Browse all destinations
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </div>

          {popular.length > 0 && (
            <div className="mt-8 w-full max-w-3xl">
              <p className="text-eyebrow">Popular</p>
              <ul className="-mx-4 mt-4 flex snap-x snap-mandatory items-center gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
                {popular.map((destination) => {
                  const lead = isLead(destination);
                  return (
                    <li key={destination._id} className="shrink-0 snap-start">
                      <Link
                        href={`/destinations/${destination.slug}`}
                        className={cn(
                          "focus-brand inline-flex items-center gap-2.5 rounded-full border bg-card font-medium text-foreground transition-colors hover:bg-surface",
                          lead
                            ? "border-brand/40 py-2 pr-5 pl-2.5 text-base ring-2 ring-brand/20"
                            : "border-border py-1.5 pr-4 pl-2 text-sm",
                        )}
                      >
                        <CountryFlag
                          countryCode={destination.countryCode}
                          name=""
                          size={lead ? "md" : "sm"}
                        />
                        {lead ? "USA" : destination.name}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <ul className="mt-16 flex flex-col items-center gap-3 border-t border-border pt-8 sm:flex-row sm:gap-x-8">
            {ASSURANCES.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.label}
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <Icon className="size-4 shrink-0 text-brand" aria-hidden />
                  {item.label}
                </li>
              );
            })}
          </ul>
        </FadeIn>
      </div>
    </section>
  );
}
