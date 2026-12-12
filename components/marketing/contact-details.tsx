"use client";

import { ChevronRight, Mail, MapPin, MessageCircle, Phone } from "lucide-react";

import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSiteSettings } from "@/hooks/use-site-settings";
import { phoneDigits } from "@/lib/helpers/format";
import { cn } from "@/lib/utils";

/**
 * Contact details, read through `useSiteSettings` so staff can change the
 * phone number or address from Admin → Settings without a deploy. The
 * constants in `lib/constants/site.ts` are the fallback, which is why this
 * renders correctly against an empty database.
 */
export function ContactDetails({
  className,
  layout = "stack",
  withWhatsApp = true,
}: {
  className?: string;
  layout?: "stack" | "grid" | "rows";
  withWhatsApp?: boolean;
}) {
  const settings = useSiteSettings();

  const items = [
    {
      icon: Phone,
      label: "Phone",
      value: settings.phoneDisplay,
      href: `tel:+${phoneDigits(settings.phone)}`,
      secondary: settings.phoneSecondaryDisplay,
      secondaryHref: `tel:+${phoneDigits(settings.phoneSecondary)}`,
    },
    {
      icon: Mail,
      label: "Email",
      value: settings.email,
      href: `mailto:${settings.email}`,
    },
    {
      icon: MapPin,
      label: "Office",
      value: settings.address,
    },
  ];

  if (layout === "rows") {
    const rows = [
      {
        icon: MessageCircle,
        label: "WhatsApp",
        value: "Message us",
        href: `https://wa.me/${phoneDigits(settings.whatsapp)}?text=${encodeURIComponent(
          "Hi VisaDrive, I would like help with a visa application.",
        )}`,
        external: true,
      },
      {
        icon: Phone,
        label: "Call",
        value: settings.phoneDisplay,
        href: `tel:+${phoneDigits(settings.phone)}`,
      },
      {
        icon: Mail,
        label: "Email",
        value: settings.email,
        href: `mailto:${settings.email}`,
      },
      {
        icon: MapPin,
        label: "Visit",
        value: settings.address,
        href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.address)}`,
        external: true,
      },
    ];
    return (
      <div className={className}>
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.label}>
              <a
                href={row.href}
                {...(row.external
                  ? { target: "_blank", rel: "noopener noreferrer" }
                  : {})}
                className="group flex items-center gap-4 rounded-3xl border border-border bg-card p-5 transition-shadow duration-300 hover:elev-sm focus-brand motion-reduce:transition-none"
              >
                <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface text-foreground">
                  <row.icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-muted-foreground">
                    {row.label}
                  </span>
                  <span className="mt-0.5 block break-words text-base font-medium text-foreground sm:text-lg">
                    {row.value}
                  </span>
                </span>
                <ChevronRight
                  className="size-5 shrink-0 text-muted-foreground transition-transform duration-300 group-hover:translate-x-0.5"
                  aria-hidden
                />
              </a>
            </li>
          ))}
        </ul>
        {settings.businessHours && (
          <p className="mt-5 px-2 text-sm text-muted-foreground">
            {settings.businessHours}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      <ul
        className={cn(
          layout === "grid" &&
            "grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3",
          layout === "stack" && "space-y-5",
        )}
      >
        {items.map((item) => (
          <li
            key={item.label}
            className={cn(
              layout === "grid" && "bg-card p-5",
              layout === "stack" && "flex items-start gap-3.5",
            )}
          >
            {layout === "grid" ? (
              <>
                <span className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-brand">
                  <item.icon className="size-4" aria-hidden />
                </span>
                <p className="mt-4 text-eyebrow">{item.label}</p>
                <ContactValue item={item} className="mt-1.5" />
              </>
            ) : (
              <>
                <item.icon className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                <div className="min-w-0">
                  <p className="text-eyebrow">{item.label}</p>
                  <ContactValue item={item} className="mt-1" />
                </div>
              </>
            )}
          </li>
        ))}
      </ul>

      {settings.businessHours && (
        <p className="mt-5 text-sm text-muted-foreground">
          {settings.businessHours}
        </p>
      )}

      {withWhatsApp && (
        <div className="mt-6">
          <WhatsAppButton variant="inline" />
        </div>
      )}
    </div>
  );
}

function ContactValue({
  item,
  className,
}: {
  item: {
    value: string;
    href?: string;
    secondary?: string;
    secondaryHref?: string;
  };
  className?: string;
}) {
  return (
    <div className={cn("text-sm", className)}>
      {item.href ? (
        <a
          href={item.href}
          className="rounded-sm font-medium text-foreground underline-offset-4 transition-colors hover:text-brand hover:underline focus-brand"
        >
          {item.value}
        </a>
      ) : (
        <span className="text-muted-foreground">
          {item.value}
        </span>
      )}

      {item.secondary && item.secondaryHref && (
        <>
          <span aria-hidden className="mx-2 text-muted-foreground/50">
            ·
          </span>
          <a
            href={item.secondaryHref}
            className="rounded-sm text-muted-foreground underline-offset-4 transition-colors hover:text-brand hover:underline focus-brand"
          >
            {item.secondary}
          </a>
        </>
      )}
    </div>
  );
}

/** Thin skeleton used while a page waits on the settings query. */
export function ContactDetailsSkeleton() {
  return (
    <div className="space-y-5">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="flex items-start gap-3.5">
          <Skeleton className="size-4 rounded" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-48" />
          </div>
        </div>
      ))}
    </div>
  );
}
