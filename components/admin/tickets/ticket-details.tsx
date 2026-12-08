"use client";

import Link from "next/link";
import { Building2, ExternalLink, FileText, ShieldAlert, ShieldCheck } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ApplicationStatusBadge,
  PartnerStatusBadge,
  ToneBadge,
} from "@/components/shared/status-badge";
import {
  TICKET_CUSTOMER_TYPE_LABELS,
  ticketCategoryLabel,
} from "@/lib/constants/tickets";
import { formatDate, formatDateTime, titleCase } from "@/lib/helpers/format";

import type { TicketDetail } from "./types";

const linkClass =
  "inline-flex items-center gap-1 rounded-sm text-xs underline-offset-2 hover:underline focus-brand";

/** Facts about the ticket: who raised it, whether we trust that, and what it links to. */
export function TicketDetails({ detail }: { detail: TicketDetail }) {
  const { ticket, application, partner, contact } = detail;

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b border-border px-4 py-3">
        <CardTitle className="text-sm">Details</CardTitle>
      </CardHeader>

      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {ticket.identityVerified ? (
            <ToneBadge label="Identity verified" tone="success" size="sm" withDot={false} />
          ) : (
            <ToneBadge label="Identity not verified" tone="warning" size="sm" withDot={false} />
          )}
        </div>
        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          {ticket.identityVerified ? (
            <ShieldCheck className="mt-0.5 size-3 shrink-0" aria-hidden />
          ) : (
            <ShieldAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
          )}
          {ticket.identityVerified
            ? "The booking quoted belongs to the phone number that raised this ticket."
            : "Nothing about this person has been confirmed. Check who they are before sharing any booking details."}
        </p>

        <dl className="space-y-2 text-xs">
          <Row label="Type" value={TICKET_CUSTOMER_TYPE_LABELS[ticket.customerType]} />
          <Row label="Topic" value={ticketCategoryLabel(ticket.category)} />
          <Row label="Source" value={titleCase(ticket.source)} />
          <Row label="Created" value={formatDateTime(ticket.createdAt)} />
          <Row label="Last activity" value={formatDateTime(ticket.lastActivityAt)} />
          {ticket.resolvedAt && <Row label="Resolved" value={formatDateTime(ticket.resolvedAt)} />}
          {contact && <Row label="WhatsApp" value={`+${contact.waId}`} />}
          {ticket.bookingReference && <Row label="Booking quoted" value={ticket.bookingReference} />}
        </dl>

        <div className="rounded-lg border border-border bg-surface p-3">
          <p className="text-xs font-medium text-foreground">What the customer wrote</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
            {ticket.description}
          </p>
        </div>

        {application && (
          <div className="rounded-lg border border-border bg-surface p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <FileText className="size-3.5" aria-hidden />
              Linked booking
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {application.referenceId} · {application.destinationName} · {application.visaProductName}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <ApplicationStatusBadge status={application.status} size="sm" />
              <Link href={`/admin/applications/${application._id}`} className={linkClass}>
                Open booking
                <ExternalLink className="size-3" aria-hidden />
              </Link>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {application.appointment
                ? `Appointment: ${titleCase(application.appointment.status)}${
                    application.appointment.confirmedDate
                      ? ` · ${formatDate(application.appointment.confirmedDate, "medium")}`
                      : ""
                  }`
                : "No appointment on this booking."}
            </p>
          </div>
        )}

        {partner && (
          <div className="rounded-lg border border-border bg-surface p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Building2 className="size-3.5" aria-hidden />
              Partner
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {partner.agencyName} · {partner.partnerCode}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <PartnerStatusBadge status={partner.status} size="sm" />
              <Link href={`/admin/partners/${partner._id}`} className={linkClass}>
                Open partner
                <ExternalLink className="size-3" aria-hidden />
              </Link>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground">{value}</dd>
    </div>
  );
}
