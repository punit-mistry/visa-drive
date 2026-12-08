import Link from "next/link";
import { ArrowRight, CalendarCheck, CalendarClock, CalendarX2, Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AppointmentStatusBadge } from "@/components/shared/status-badge";
import { formatDate } from "@/lib/helpers/format";
import { formatMoney } from "@/lib/helpers/pricing";
import type { AppointmentStatusValue } from "@/lib/constants/statuses";
import { cn } from "@/lib/utils";

export interface AppointmentStatusCardProps {
  /** `getMine` / `getDraft` appointment, or the light `listMine` summary. */
  appointment:
    | {
        status: AppointmentStatusValue;
        confirmedDate?: number | null;
        preferredDates?: number[];
      }
    | null
    | undefined;
  /** From `getMine` / `listMine`: true when checkout can be opened right now. */
  paymentAvailable: boolean;
  /** What is due, in the smallest currency unit. */
  amount?: { total: number; currency: string };
  /** Where "Pay now" goes. Prop-driven so other portals can reuse the card. */
  payHref?: string;
  /** Hides the payment block once money has been collected. */
  paid?: boolean;
  className?: string;
}

export function AppointmentStatusCard({
  appointment,
  paymentAvailable,
  amount,
  payHref,
  paid = false,
  className,
}: AppointmentStatusCardProps) {
  // Bookings made before appointments existed have no record to show.
  if (!appointment) return null;

  const { status } = appointment;
  const confirmed = status === "confirmed";
  const Icon = confirmed ? CalendarCheck : status === "cancelled" ? CalendarX2 : CalendarClock;
  const preferred = appointment.preferredDates ?? [];

  return (
    <Card className={cn("gap-0 py-0", className)}>
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-xl",
                confirmed ? "bg-navy/10 text-navy dark:text-blue-300" : "bg-surface text-muted-foreground",
              )}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-eyebrow">Appointment</p>
              {confirmed && appointment.confirmedDate != null ? (
                <p className="mt-0.5 text-xl font-semibold tracking-tight">
                  Confirmed for {formatDate(appointment.confirmedDate, "long")}
                </p>
              ) : (
                <p className="mt-0.5 text-lg font-semibold tracking-tight">
                  {status === "cancelled" ? "Appointment cancelled" : "Date not confirmed yet"}
                </p>
              )}
            </div>
          </div>
          <AppointmentStatusBadge status={status} />
        </div>

        {preferred.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Your preferred dates</p>
            <ul className="flex flex-wrap gap-1.5">
              {preferred.map((date) => (
                <li
                  key={date}
                  className="rounded-full border border-brand/25 bg-brand-tint px-2.5 py-1 text-xs font-medium text-brand-deep dark:text-red-300"
                >
                  {formatDate(date, "medium")}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!confirmed && (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            A preferred date is not a confirmed appointment.
          </p>
        )}

        {!paid && status !== "cancelled" && (
          <div className="border-t border-border pt-4">
            {paymentAvailable ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Payment is open</p>
                  {amount && (
                    <p className="text-lg font-semibold tabular-nums tracking-tight">
                      {formatMoney(amount.total, amount.currency)}
                    </p>
                  )}
                </div>
                {payHref && (
                  <Button asChild size="lg">
                    <Link href={payHref}>
                      Pay now
                      <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  </Button>
                )}
              </div>
            ) : !confirmed ? (
              <p className="text-sm text-muted-foreground">
                Payment opens after your appointment is confirmed.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </Card>
  );
}
