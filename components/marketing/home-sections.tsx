"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import {
  ArrowRight,
  FileSearch,
  HandCoins,
  Headset,
  MessageCircle,
  Phone,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import { Reveal, RevealItem } from "@/components/marketing/reveal";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { VALUE_PROPS } from "@/lib/constants/site";
import { phoneDigits } from "@/lib/helpers/format";

function Heading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <Reveal className="mx-auto max-w-2xl text-center">
      <p className="text-eyebrow">{eyebrow}</p>
      <h2 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">{title}</h2>
      {description && (
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
    </Reveal>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Why VisaDrive                                */
/* -------------------------------------------------------------------------- */

/** Four of the client's own value propositions, by title, with their icons. */
const WHY: { title: (typeof VALUE_PROPS)[number]["title"]; icon: LucideIcon }[] = [
  { title: "Clear, Honest Advice", icon: ShieldCheck },
  { title: "Careful Document Checking", icon: FileSearch },
  { title: "No Advance Payment", icon: HandCoins },
  { title: "Dedicated Customer Support", icon: Headset },
];

export function HomeWhy() {
  return (
    <section className="bg-surface py-16 md:py-32">
      <div className="container-page">
        <Heading eyebrow="Why VisaDrive" title="Visas, without the guesswork" />

        <ul className="mt-12 grid gap-x-8 md:mt-16 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {WHY.map((item, index) => {
            const prop = VALUE_PROPS.find((p) => p.title === item.title);
            if (!prop) return null;
            const Icon = item.icon;
            return (
              <RevealItem key={prop.title} as="li" index={index}>
                <span className="flex size-11 items-center justify-center rounded-lg border border-border bg-card text-foreground">
                  <Icon className="size-5" aria-hidden />
                </span>
                <h3 className="mt-5 text-base font-semibold text-foreground">
                  {prop.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {prop.body}
                </p>
              </RevealItem>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                                    FAQ                                     */
/* -------------------------------------------------------------------------- */

interface FaqRow {
  _id: string;
  question: string;
  answer: string;
}

const MAX_FAQS = 6;

/**
 * Questions come only from the database. There is no fallback copy: an answer
 * about fees or eligibility that nobody at VisaDrive wrote would be an
 * invented fact.
 */
export function HomeFaq() {
  const faqs = useQuery(api.visaFAQs.listPublic, { scope: "global" }) as
    | FaqRow[]
    | undefined;
  const settings = useSiteSettings();

  if (faqs !== undefined && faqs.length === 0) return null;

  const whatsappHref = `https://wa.me/${phoneDigits(settings.whatsapp)}?text=${encodeURIComponent(
    "Hi VisaDrive, I have a question about a visa appointment.",
  )}`;

  return (
    <section className="bg-background py-16 md:py-32">
      <div className="container-page">
        <Heading eyebrow="FAQ" title="Questions, answered" />

        <div className="mx-auto mt-12 max-w-3xl">
          {faqs === undefined ? (
            <div className="space-y-5" aria-busy aria-label="Loading questions">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="border-b border-border pb-5">
                  <Skeleton className="h-5 w-3/5" />
                </div>
              ))}
            </div>
          ) : (
            <Reveal>
              <Accordion type="single" collapsible>
                {faqs.slice(0, MAX_FAQS).map((faq) => (
                  <AccordionItem key={faq._id} value={faq._id}>
                    <AccordionTrigger className="text-left text-base font-medium hover:no-underline">
                      {faq.question}
                    </AccordionTrigger>
                    <AccordionContent className="max-w-prose whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                      {faq.answer}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </Reveal>
          )}

          <Reveal className="mt-10 rounded-3xl border border-border bg-surface p-6 text-center sm:p-10">
            <h3 className="text-lg font-semibold text-foreground">
              Still have questions?
            </h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Our team in Khar West is happy to help.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild className="rounded-full">
                <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" aria-hidden />
                  WhatsApp us
                </a>
              </Button>
              <Button asChild variant="outline" className="rounded-full">
                <a href={`tel:+${phoneDigits(settings.phone)}`}>
                  <Phone className="size-4" aria-hidden />
                  {settings.phoneDisplay}
                </a>
              </Button>
              <Button asChild variant="outline" className="rounded-full">
                <Link href="/contact">Contact form</Link>
              </Button>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 Final CTA                                  */
/* -------------------------------------------------------------------------- */

export function HomeCta() {
  return (
    <section className="bg-surface py-16 md:py-32">
      <div className="container-page">
        <Reveal className="mx-auto flex max-w-2xl flex-col items-center text-center">
          <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            Ready when you are.
          </h2>
          <Button
            asChild
            size="lg"
            className="mt-10 h-12 rounded-full px-8 text-[15px] font-semibold"
          >
            <Link href="/destinations">
              Start your visa journey
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </Button>
        </Reveal>
      </div>
    </section>
  );
}
