"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { Check, ChevronRight, ExternalLink, Info, SearchX } from "lucide-react";

import { api } from "@/convex/_generated/api";
import {
  categoryLabel,
  ENTRY_TYPE_LABELS,
  PAYMENT_MODE_LABELS,
  productPrice,
  productProcessingTime,
  standardPrice,
  type CatalogueProduct,
} from "@/components/marketing/catalogue";
import { Crumbs } from "@/components/marketing/crumbs";
import { LegalNotes } from "@/components/marketing/legal-notes";
import { FadeIn, Reveal } from "@/components/marketing/reveal";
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
import { useBottomBar } from "@/hooks/use-bottom-bar";
import { formatDate } from "@/lib/helpers/format";
import { formatMoney } from "@/lib/helpers/pricing";

interface Requirement {
  _id: string;
  label: string;
  description?: string;
  isMandatory: boolean;
  appliesTo: string;
}

interface VisaProductDetailData extends CatalogueProduct {
  detailedDescription?: string;
  eligibilityNotes?: string;
  importantInformation?: string;
  taxPercent: number;
  additionalCharges: number;
  officialSourceUrl?: string;
  lastVerifiedAt?: number;
  isPreview: boolean;
  destination: {
    _id: string;
    slug: string;
    name: string;
    flagEmoji: string;
    countryCode: string;
  };
  requirements: Requirement[];
  faqs: Array<{ _id: string; question: string; answer: string }>;
}

const APPLIES_TO_LABELS: Record<string, string> = {
  all: "",
  adult: "Adults",
  minor: "Minors",
  employed: "Employed applicants",
  self_employed: "Self-employed applicants",
  student: "Students",
  retired: "Retired applicants",
};

/**
 * One visa product.
 *
 * Fees, processing times, validity, document checklists and eligibility notes
 * are all admin-configured. Each block below renders only when the database
 * holds a value for it, and the `isDemoContent` flag puts a "Sample data"
 * badge directly beside the price it applies to.
 *
 * Layout: a light, centred title block, then an editorial column on the left
 * and a sticky summary card on the right. On mobile the summary collapses to a
 * fixed bottom bar carrying the price and the primary CTA.
 */
export function VisaProductDetail({
  destinationSlug,
  slug,
}: {
  destinationSlug: string;
  slug: string;
}) {
  useBottomBar("lg");
  const product = useQuery(api.visaProducts.getBySlug, {
    destinationSlug,
    slug,
  }) as VisaProductDetailData | null | undefined;

  if (product === undefined) return <ProductSkeleton />;

  if (product === null) {
    return (
      <section className="bg-background py-16 md:py-28">
        <div className="container-page">
          <EmptyState
            icon={SearchX}
            title="We could not find that visa"
            description="It may have been renamed or withdrawn from the catalogue."
            action={
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button asChild className="rounded-full">
                  <Link href={`/destinations/${destinationSlug}`}>
                    Back to destination
                  </Link>
                </Button>
                <Button asChild variant="outline" className="rounded-full">
                  <Link href="/contact">Ask us about this visa</Link>
                </Button>
              </div>
            }
          />
        </div>
      </section>
    );
  }

  const price = productPrice(product);
  const standard = standardPrice(product);
  const processing = productProcessingTime(product);
  const entry = ENTRY_TYPE_LABELS[product.entryType];
  const paymentMode = PAYMENT_MODE_LABELS[product.paymentMode];

  const hasGovernmentFee = product.governmentFee > 0;
  const hasServiceFee = product.serviceFee > 0;

  return (
    <>
      {product.isPreview && (
        <div className="border-b border-warning/25 bg-warning-soft">
          <div className="container-wide py-2.5 text-sm font-medium text-warning">
            Draft preview — this visa is not published and is visible to staff
            only.
          </div>
        </div>
      )}

      {/* ------------------------------ title ------------------------------ */}
      <section className="bg-background pb-14 pt-8 sm:pb-16">
        <div className="container-page">
          <Crumbs
            items={[
              { label: "Destinations", href: "/destinations" },
              {
                label: product.destination.name,
                href: `/destinations/${product.destination.slug}`,
              },
              { label: product.name },
            ]}
          />

          <FadeIn className="mx-auto mt-10 max-w-3xl text-center sm:mt-14">
            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm font-medium text-muted-foreground">
              <span aria-hidden className="text-xl leading-none">
                {product.destination.flagEmoji}
              </span>
              {product.destination.name}
              <span aria-hidden>·</span>
              {categoryLabel(product.category)}
              {product.visaType && (
                <>
                  <span aria-hidden>·</span>
                  {product.visaType}
                </>
              )}
            </p>

            <h1 className="mt-4 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              {product.name}
            </h1>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
              {product.shortDescription}
            </p>
          </FadeIn>
        </div>
      </section>

      <section className="bg-surface py-16 pb-32 md:py-24 lg:pb-24">
        <div className="container-page grid gap-14 lg:grid-cols-12 lg:gap-16">
          {/* ----------------------------- main ----------------------------- */}
          <div className="space-y-16 lg:col-span-7 lg:space-y-20 xl:col-span-8">
            {product.detailedDescription && (
              <Reveal>
                <p className="text-eyebrow">Overview</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">About this visa</h2>
                <p className="mt-6 max-w-prose whitespace-pre-line text-base leading-relaxed text-muted-foreground sm:text-lg">
                  {product.detailedDescription}
                </p>
              </Reveal>
            )}

            {product.requirements.length > 0 && (
              <Reveal>
                <p className="text-eyebrow">Checklist</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                  Documents you will need
                </h2>
                <p className="mt-4 max-w-prose text-base leading-relaxed text-muted-foreground">
                  The checklist recorded for this visa. We review each document
                  before anything is submitted.
                </p>
                <ul className="mt-8 divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">
                  {product.requirements.map((requirement) => {
                    const audience = APPLIES_TO_LABELS[requirement.appliesTo];
                    return (
                      <li key={requirement._id} className="flex gap-4 p-5 sm:p-6">
                        <span
                          aria-hidden
                          className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-foreground"
                        >
                          <Check className="size-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-base font-medium text-foreground">
                            {requirement.label}
                            {!requirement.isMandatory && (
                              <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                Optional
                              </span>
                            )}
                            {audience && (
                              <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                {audience}
                              </span>
                            )}
                          </p>
                          {requirement.description && (
                            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                              {requirement.description}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Reveal>
            )}

            {product.eligibilityNotes && (
              <Reveal>
                <p className="text-eyebrow">Eligibility</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Who can apply</h2>
                <p className="mt-6 max-w-prose whitespace-pre-line text-base leading-relaxed text-muted-foreground sm:text-lg">
                  {product.eligibilityNotes}
                </p>
              </Reveal>
            )}

            {product.importantInformation && (
              <Reveal>
                <div className="flex items-start gap-4 rounded-3xl border border-border bg-card p-6 sm:p-7">
                  <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Important information
                    </h2>
                    <p className="mt-2 max-w-prose whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                      {product.importantInformation}
                    </p>
                  </div>
                </div>
              </Reveal>
            )}

            {product.faqs.length > 0 && (
              <Reveal>
                <p className="text-eyebrow">FAQ</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                  Questions about this visa
                </h2>
                <Accordion
                  type="single"
                  collapsible
                  className="mt-8 border-t border-border"
                >
                  {product.faqs.map((faq) => (
                    <AccordionItem key={faq._id} value={faq._id}>
                      <AccordionTrigger className="py-5 text-left text-base font-medium hover:no-underline sm:text-lg">
                        {faq.question}
                      </AccordionTrigger>
                      <AccordionContent className="max-w-prose whitespace-pre-line text-base leading-relaxed text-muted-foreground">
                        {faq.answer}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </Reveal>
            )}

            <LegalNotes
              className="bg-card"
              keys={[
                "notAffiliated",
                "noGuarantee",
                "governmentFeesSeparate",
                "accuracyObligation",
              ]}
            />
          </div>

          {/* ---------------------------- sidebar ---------------------------- */}
          <aside id="summary" className="scroll-mt-24 lg:col-span-5 xl:col-span-4">
            <div className="lg:sticky lg:top-28">
              <div className="rounded-3xl border border-border bg-card p-6 elev-sm sm:p-8">
                {price !== null ? (
                  <>
                    <p className="text-sm text-muted-foreground">Price per traveller</p>
                    <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-4xl font-semibold leading-none sm:text-5xl tracking-tight text-foreground">
                        {formatMoney(price, product.currency, "en-IN", {
                          hideDecimals: true,
                        })}
                      </span>
                      {standard !== null && (
                        <span className="text-base text-muted-foreground line-through">
                          {formatMoney(standard, product.currency, "en-IN", {
                            hideDecimals: true,
                          })}
                        </span>
                      )}
                    </p>
                    {product.isDemoContent && (
                      <DemoContentBadge className="mt-4" />
                    )}

                    {(hasGovernmentFee || hasServiceFee) && (
                      <dl className="mt-6 space-y-2.5 border-t border-border pt-6 text-sm">
                        {hasGovernmentFee && (
                          <div className="flex items-baseline justify-between gap-4">
                            <dt className="text-muted-foreground">
                              Government fee
                            </dt>
                            <dd className="font-medium text-foreground">
                              {formatMoney(
                                product.governmentFee,
                                product.currency,
                                "en-IN",
                                { hideDecimals: true },
                              )}
                            </dd>
                          </div>
                        )}
                        {hasServiceFee && (
                          <div className="flex items-baseline justify-between gap-4">
                            <dt className="text-muted-foreground">
                              VisaDrive service fee
                            </dt>
                            <dd className="font-medium text-foreground">
                              {formatMoney(
                                product.serviceFee,
                                product.currency,
                                "en-IN",
                                { hideDecimals: true },
                              )}
                            </dd>
                          </div>
                        )}
                        {product.additionalCharges > 0 && (
                          <div className="flex items-baseline justify-between gap-4">
                            <dt className="text-muted-foreground">
                              Additional charges
                            </dt>
                            <dd className="font-medium text-foreground">
                              {formatMoney(
                                product.additionalCharges,
                                product.currency,
                                "en-IN",
                                { hideDecimals: true },
                              )}
                            </dd>
                          </div>
                        )}
                        {product.taxPercent > 0 && (
                          <div className="flex items-baseline justify-between gap-4">
                            <dt className="text-muted-foreground">Tax</dt>
                            <dd className="font-medium text-foreground">
                              {product.taxPercent}%
                            </dd>
                          </div>
                        )}
                      </dl>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">Price</p>
                    <p className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
                      Quoted on enquiry
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      We have not published a fee for this visa yet. Ask us and we
                      will give you the current figure.
                    </p>
                  </>
                )}

                <dl className="mt-6 space-y-3 border-t border-border pt-6 text-sm">
                  {processing && (
                    <Row label="Processing time" value={processing} />
                  )}
                  {entry && entry !== ENTRY_TYPE_LABELS.not_applicable && (
                    <Row label="Entry" value={entry} />
                  )}
                  {typeof product.validityDays === "number" &&
                    product.validityDays > 0 && (
                      <Row
                        label="Validity"
                        value={`${product.validityDays} days`}
                      />
                    )}
                  {typeof product.maxStayDays === "number" &&
                    product.maxStayDays > 0 && (
                      <Row
                        label="Maximum stay"
                        value={`${product.maxStayDays} days`}
                      />
                    )}
                  {paymentMode && <Row label="Payment" value={paymentMode} />}
                </dl>

                <div className="mt-7 space-y-3">
                  <Button
                    asChild
                    size="lg"
                    className="h-12 w-full rounded-full text-[15px] font-semibold"
                  >
                    <Link href={`/apply?product=${product._id}`}>
                      Book appointment
                    </Link>
                  </Button>
                  <Link
                    href={`/contact?destination=${encodeURIComponent(
                      product.destination.name,
                    )}&visa=${encodeURIComponent(product.name)}`}
                    className="flex items-center justify-center gap-0.5 rounded-sm py-1 text-sm font-medium text-brand focus-brand hover:underline"
                  >
                    Talk to an expert
                    <ChevronRight className="size-4" aria-hidden />
                  </Link>
                </div>

                {product.officialSourceUrl && (
                  <p className="mt-6 border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground">
                    Official source:{" "}
                    <a
                      href={product.officialSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="link-rule rounded-sm font-medium text-brand focus-brand"
                    >
                      view
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                    {product.lastVerifiedAt && (
                      <> · last checked {formatDate(product.lastVerifiedAt)}</>
                    )}
                  </p>
                )}
              </div>

              <ul className="mt-6 space-y-3 px-1 text-sm text-muted-foreground">
                {[
                  "Documents checked before submission",
                  "One team on your booking, start to finish",
                  "Updates recorded in your dashboard",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </section>

      {/* Mobile: the summary card is far down the page, so the price and the
          primary action stay pinned to the bottom edge. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <div className="container-page flex items-center justify-between gap-4 py-3">
          <div className="min-w-0">
            {price !== null ? (
              <>
                <p className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground">
                  {formatMoney(price, product.currency, "en-IN", {
                    hideDecimals: true,
                  })}
                </p>
                {product.isDemoContent ? (
                  <DemoContentBadge className="mt-1" />
                ) : (
                  <p className="text-xs text-muted-foreground">per traveller</p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Quoted on enquiry</p>
            )}
          </div>
          <Button asChild size="lg" className="h-11 shrink-0 rounded-full px-6 font-semibold">
            <Link href={`/apply?product=${product._id}`}>Book appointment</Link>
          </Button>
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground">{value}</dd>
    </div>
  );
}

function ProductSkeleton() {
  return (
    <>
      <section className="bg-background pb-14 pt-8" aria-busy aria-label="Loading visa">
        <div className="container-page">
          <Skeleton className="h-4 w-64" />
          <div className="mx-auto mt-14 flex max-w-3xl flex-col items-center">
            <Skeleton className="h-4 w-56" />
            <Skeleton className="mt-4 h-14 w-full max-w-xl" />
            <Skeleton className="mt-4 h-5 w-full max-w-md" />
          </div>
        </div>
      </section>
      <section className="bg-surface py-16 md:py-24">
        <div className="container-page grid gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="space-y-6 lg:col-span-7 xl:col-span-8">
            <Skeleton className="h-9 w-56" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-64 w-full rounded-3xl" />
          </div>
          <div className="lg:col-span-5 xl:col-span-4">
            <Skeleton className="h-[26rem] w-full rounded-3xl" />
          </div>
        </div>
      </section>
    </>
  );
}
