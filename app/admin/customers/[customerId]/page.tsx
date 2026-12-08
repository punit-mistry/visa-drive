"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { ArrowLeft, FileText, Handshake, Mail, User } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CredentialsPanel } from "@/components/admin/credentials-panel";
import { EditCustomerDialog } from "@/components/admin/edit-customer-dialog";
import { PageHeader } from "@/components/shared/page-header";
import {
  AppointmentStatusBadge,
  ApplicationStatusBadge,
  PaymentRecordStatusBadge,
  PaymentStatusBadge,
  ToneBadge,
} from "@/components/shared/status-badge";
import { DetailSkeleton, EmptyState, ErrorState } from "@/components/shared/states";
import { useCurrentUser } from "@/hooks/use-current-user";
import { formatDate, formatDateTime, formatPhone } from "@/lib/helpers/format";
import { formatMoney } from "@/lib/helpers/pricing";
import { PERMISSIONS } from "@/lib/constants/roles";
import type {
  ApplicationStatus,
  PaymentStatusValue,
} from "@/lib/constants/statuses";

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default function AdminCustomerDetailPage() {
  const customerId = param(useParams().customerId) as Id<"users">;
  const { can, user: currentUser, isLoading: userLoading } = useCurrentUser();
  const canView = can(PERMISSIONS.CUSTOMER_VIEW);
  const canEdit = can(PERMISSIONS.CUSTOMER_EDIT);
  const canRevealCredentials = can(PERMISSIONS.CREDENTIAL_REVEAL);
  const canUpdateStatus = can(PERMISSIONS.APPLICATION_UPDATE_STATUS);

  // A refused query throws during render, so it only runs once we know the
  // caller may see customers. The server still decides.
  const profile = useQuery(
    api.users.customerProfile,
    canView ? { userId: customerId } : "skip",
  );

  if (userLoading || (canView && profile === undefined)) return <DetailSkeleton />;
  if (!canView || profile === null || profile === undefined) {
    return (
      <ErrorState
        title="Customer not found"
        description="This customer does not exist or you do not have access to them."
      />
    );
  }

  const { user, partnerLinks, bookings } = profile;
  const isB2B = partnerLinks.length > 0;

  // One credential record exists per owner slot: the customer's own, and one
  // per partner who booked for them. Each is reached through a booking that
  // belongs to that slot, so the server's booking-level access checks (and the
  // reveal audit) apply unchanged.
  const slots: {
    key: string;
    title: string;
    applicationId: Id<"applications">;
    visible: boolean;
  }[] = [];
  const seen = new Set<string>();
  for (const booking of bookings) {
    const slotKey = booking.partnerId ?? "direct";
    if (seen.has(slotKey)) continue;
    seen.add(slotKey);
    const partnerName = booking.partnerId
      ? (partnerLinks.find((link) => link.partnerId === booking.partnerId)
          ?.partnerName ?? "a partner")
      : null;
    slots.push({
      key: slotKey,
      title: partnerName
        ? `Portal credentials held by ${partnerName}`
        : "Portal credentials (direct bookings)",
      applicationId: booking._id,
      visible:
        canRevealCredentials ||
        (canUpdateStatus &&
          !!currentUser &&
          booking.assignedAgentId === currentUser._id),
    });
  }
  const visibleSlots = slots.filter((slot) => slot.visible);

  return (
    <div className="space-y-6">
      <PageHeader
        title={user.fullName}
        description={user.email}
        breadcrumbs={[
          { label: "Customers", href: "/admin/customers" },
          { label: user.fullName },
        ]}
        actions={
          <Button asChild variant="outline">
            <Link href="/admin/customers">
              <ArrowLeft className="size-4" aria-hidden />
              All customers
            </Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {(!isB2B || bookings.some((b) => !b.partnerId)) && (
          <ToneBadge label="B2C" tone="info" />
        )}
        {isB2B && <ToneBadge label="B2B" tone="progress" />}
        <ToneBadge
          label={user.status === "active" ? "Active" : user.status}
          tone={user.status === "active" ? "success" : "warning"}
        />
        <span className="text-xs text-muted-foreground">
          Joined {formatDate(user.createdAt)}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <User className="size-4" aria-hidden />
                Profile
              </CardTitle>
              {canEdit && (
                <EditCustomerDialog
                  customer={{
                    _id: user._id,
                    fullName: user.fullName,
                    email: user.email,
                    phone: user.phone,
                  }}
                />
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 text-sm sm:grid-cols-2">
                <Info label="Name" value={user.fullName} />
                <Info label="Email" value={user.email} />
                <Info label="Phone" value={formatPhone(user.phone)} />
                <Info
                  label="Last active"
                  value={user.lastActiveAt ? formatDateTime(user.lastActiveAt) : "Never"}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <a href={`mailto:${user.email}`}>
                    <Mail className="size-3.5" aria-hidden />
                    Email customer
                  </a>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Bookings</CardTitle>
              <span className="text-xs text-muted-foreground">
                {bookings.length} shown
              </span>
            </CardHeader>
            <CardContent className="space-y-3">
              {bookings.length === 0 ? (
                <EmptyState
                  compact
                  title="No bookings yet"
                  description="This customer has not started an application."
                />
              ) : (
                bookings.map((booking) => (
                  <Link
                    key={booking._id}
                    href={`/admin/applications/${booking._id}`}
                    className="block rounded-lg border border-border p-4 transition-colors hover:bg-muted/40 focus-brand"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium tabular-nums">
                          {booking.referenceId}
                          {booking.isDraft && (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">
                              Draft
                            </span>
                          )}
                        </p>
                        <p className="truncate text-sm text-muted-foreground">
                          {booking.visaProductName} · {booking.destinationName}
                        </p>
                      </div>
                      <p className="text-sm tabular-nums">
                        {formatMoney(booking.pricing.total, booking.pricing.currency)}
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <ApplicationStatusBadge
                        status={booking.status as ApplicationStatus}
                        size="sm"
                      />
                      <PaymentStatusBadge
                        status={booking.paymentStatus as PaymentStatusValue}
                        size="sm"
                      />
                      {!booking.isDraft && booking.appointment && (
                        <span className="flex items-center gap-1.5">
                          <AppointmentStatusBadge
                            status={booking.appointment.status}
                            size="sm"
                          />
                          {booking.appointment.status === "confirmed" &&
                            booking.appointment.confirmedDate !== undefined && (
                              <span className="text-xs tabular-nums text-muted-foreground">
                                {formatDate(booking.appointment.confirmedDate)}
                              </span>
                            )}
                        </span>
                      )}
                      {booking.partnerId && (
                        <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[11px]">
                          <Handshake aria-hidden />
                          B2B
                        </Badge>
                      )}
                    </div>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payment history</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {profile.recentPayments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments yet.</p>
              ) : (
                profile.recentPayments.map((payment) => (
                  <div
                    key={payment._id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium tabular-nums">
                        {formatMoney(payment.amount, payment.currency)}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {payment.receiptNumber} · {formatDate(payment.createdAt)}
                      </p>
                    </div>
                    <PaymentRecordStatusBadge status={payment.status} size="sm" />
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>At a glance</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Line label="Applications" value={String(profile.counts.applications)} />
              <Line label="Drafts" value={String(profile.counts.drafts)} />
              <Line
                label="Documents"
                value={
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="size-3.5 text-muted-foreground" aria-hidden />
                    {profile.documentCount}
                  </span>
                }
              />
              <Line
                label="Paid"
                value={formatMoney(profile.totals.paid, profile.totals.currency)}
              />
              <Line
                label="Refunded"
                value={formatMoney(profile.totals.refunded, profile.totals.currency)}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Handshake className="size-4" aria-hidden />
                Partners
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {partnerLinks.length === 0 ? (
                <p className="text-muted-foreground">
                  No partner holds this customer. They book directly.
                </p>
              ) : (
                partnerLinks.map((link) => (
                  <div
                    key={link.partnerCustomerId}
                    className="rounded-lg border border-border p-3"
                  >
                    {link.partnerId ? (
                      <Link
                        href={`/admin/partners/${link.partnerId}`}
                        className="font-medium text-primary hover:underline focus-brand"
                      >
                        {link.partnerName ?? "Partner"}
                      </Link>
                    ) : (
                      <p className="font-medium">A partner agency</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {link.bookingCount} booking{link.bookingCount === 1 ? "" : "s"}
                      {link.reference ? ` · ref ${link.reference}` : ""}
                      {link.isArchived ? " · archived" : ""}
                    </p>
                  </div>
                ))
              )}
              {partnerLinks.some((link) => link.partnerId === null) && (
                <p className="text-xs text-muted-foreground">
                  Your role cannot see partner details.
                </p>
              )}
            </CardContent>
          </Card>

          {visibleSlots.map((slot) => (
            <CredentialsPanel
              key={slot.key}
              applicationId={slot.applicationId}
              canWrite={canRevealCredentials}
              title={slot.title}
            />
          ))}
          {slots.length === 0 && canRevealCredentials && (
            <Card>
              <CardHeader>
                <CardTitle>Appointment portal credentials</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                Credentials are reached through a booking, and this customer has none yet.
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm">{value}</p>
    </div>
  );
}

function Line({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
