import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { NOTIFICATION_TYPES, dedupeKeys } from "../../lib/constants/notifications";
import { SITE } from "../../lib/constants/site";
import { formatDate } from "../../lib/helpers/format";
import { formatMoney } from "../../lib/helpers/pricing";
import { notifyPartnerOfApplicationEvent } from "./partners";

/* ============================================================================
 * Appointment helpers shared by `applications`, `appointments`, `payments`,
 * `partnerBookings` and `applicants`. No function here is an entry point, so
 * nothing in this file does its own authorisation — callers do.
 * ========================================================================== */

export type AppointmentState = NonNullable<Doc<"applications">["appointment"]>;

/** Application statuses after which an appointment can no longer be arranged. */
export const APPOINTMENT_CLOSED_STATUSES = [
  "draft",
  "cancelled",
  "rejected",
  "completed",
] as const;

/**
 * The internal `staffNote` is the office's; it never reaches a customer or a
 * partner. Applied to every non-staff read of an application row.
 */
export function withoutStaffNote<T extends Doc<"applications">>(application: T): T {
  if (!application.appointment || application.appointment.staffNote === undefined) {
    return application;
  }
  const { staffNote: _staffNote, ...appointment } = application.appointment;
  void _staffNote;
  return { ...application, appointment } as T;
}

/** The light shape list screens need. Never carries `staffNote`. */
export function appointmentSummary(application: Doc<"applications">) {
  const a = application.appointment;
  if (!a) return null;
  return {
    status: a.status,
    confirmedDate: a.confirmedDate ?? null,
    preferredCount: a.preferredDates.length,
    version: a.version,
  };
}

/**
 * True when the customer (or placing partner) can start an online checkout.
 *
 * Legacy rule: a booking with NO `appointment` field predates the
 * appointment-first flow and stays payable as before, so in-flight old
 * bookings are not stranded. Anything that has an `appointment` must have it
 * confirmed first.
 */
export function isPaymentAvailable(application: Doc<"applications">): boolean {
  if (application.isDraft) return false;
  if (application.appointment && application.appointment.status !== "confirmed") {
    return false;
  }
  // `pending` = a checkout was opened but not completed; it must stay
  // resumable (the reusable-order logic in `prepareOrderInternal` handles it).
  if (
    application.paymentStatus !== "unpaid" &&
    application.paymentStatus !== "pending" &&
    application.paymentStatus !== "partially_paid" &&
    application.paymentStatus !== "failed"
  ) {
    return false;
  }
  if (
    application.paymentMode !== "pay_now" &&
    application.paymentMode !== "pay_after_confirmation"
  ) {
    return false;
  }
  return application.pricing.total > 0;
}

/** Travellers and passport data freeze once the date is fixed or money has moved. */
export function isBookingLocked(application: Doc<"applications">): boolean {
  return (
    application.appointment?.status === "confirmed" ||
    application.paymentStatus === "paid" ||
    application.paymentStatus === "partially_paid"
  );
}

/* -------------------------------------------------------------------------- */
/*                               notifications                                */
/* -------------------------------------------------------------------------- */

type AppointmentKind = "confirmed" | "rescheduled" | "cancelled";

/**
 * Tell the traveller (and the placing partner, on a B2B booking) about an
 * appointment event. `version` is in every dedupe key, so a reschedule is a new
 * event and is never swallowed by the confirmation's key. Date and reference
 * only — never a portal credential.
 */
export async function notifyAppointmentEvent(
  ctx: MutationCtx,
  application: Doc<"applications">,
  input: {
    kind: AppointmentKind;
    version: number;
    date?: number;
    reason?: string;
  },
): Promise<void> {
  const { kind, version, date, reason } = input;
  const dateText = date !== undefined ? formatDate(date, "long") : "";

  const customerType =
    kind === "confirmed"
      ? NOTIFICATION_TYPES.APPOINTMENT_CONFIRMED
      : kind === "rescheduled"
        ? NOTIFICATION_TYPES.APPOINTMENT_RESCHEDULED
        : NOTIFICATION_TYPES.APPOINTMENT_CANCELLED;
  const partnerType =
    kind === "confirmed"
      ? NOTIFICATION_TYPES.PARTNER_APPOINTMENT_CONFIRMED
      : kind === "rescheduled"
        ? NOTIFICATION_TYPES.PARTNER_APPOINTMENT_RESCHEDULED
        : NOTIFICATION_TYPES.PARTNER_APPOINTMENT_CANCELLED;
  const dedupeKey =
    kind === "confirmed"
      ? dedupeKeys.appointmentConfirmed(application._id, version)
      : kind === "rescheduled"
        ? dedupeKeys.appointmentRescheduled(application._id, version)
        : dedupeKeys.appointmentCancelled(application._id, version);

  const headline =
    kind === "confirmed"
      ? `Appointment confirmed${dateText ? ` for ${dateText}` : ""}`
      : kind === "rescheduled"
        ? `Appointment moved${dateText ? ` to ${dateText}` : ""}`
        : "Appointment cancelled";
  const detail = reason?.trim() ? ` ${reason.trim()}` : "";

  const extra = {
    appointmentKind: kind,
    appointmentDate: date,
    reason: reason?.trim() || undefined,
  };

  await ctx.scheduler.runAfter(0, internal.notifications.dispatch, {
    userId: application.userId,
    type: customerType,
    title: `${application.referenceId}: ${headline}`,
    body: `Your ${application.visaProductName} appointment for ${application.destinationName}: ${headline.toLowerCase()}.${detail}`,
    link: `/dashboard/applications/${application._id}`,
    dedupeKey,
    applicationId: application._id,
    emailData: {
      customerName: application.customerName,
      recipientName: application.customerName,
      referenceId: application.referenceId,
      destinationName: application.destinationName,
      visaProductName: application.visaProductName,
      applicationUrl: `/dashboard/applications/${application._id}`,
      ...extra,
    },
  });

  await notifyPartnerOfApplicationEvent(ctx, application, {
    type: partnerType,
    title: `${application.referenceId}: ${headline}`,
    body: `${application.customerName} — ${headline.toLowerCase()}.${detail}`,
    // `partner:` prefix: the traveller and the agent both have to be told.
    dedupeKey: `partner:${dedupeKey}`,
    reason: reason?.trim() || undefined,
    extra: {
      ...extra,
      applicationUrl: `/partner/bookings/${application._id}`,
    },
  });
}

/**
 * Ask for payment, after the appointment is confirmed.
 *
 * The "payment link" is the existing in-app checkout page — Razorpay hosted
 * Payment Links are NOT implemented. `stamp` goes into the dedupe key: the
 * confirmation passes the appointment version, a staff re-send passes an
 * hourly bucket so repeated clicks cannot spam the customer.
 *
 * Returns false (and sends nothing) when there is nothing to collect online.
 */
export async function dispatchPaymentRequest(
  ctx: MutationCtx,
  application: Doc<"applications">,
  stamp: string | number,
): Promise<boolean> {
  if (!isPaymentAvailable(application)) return false;

  const total = application.pricing.total;
  const currency = application.pricing.currency;
  const dedupeKey = dedupeKeys.paymentRequested(application._id, stamp);
  const payUrl = `${SITE.url.replace(/\/$/, "")}/checkout/${application._id}`;

  await ctx.scheduler.runAfter(0, internal.notifications.dispatch, {
    userId: application.userId,
    type: NOTIFICATION_TYPES.PAYMENT_REQUESTED,
    title: `Payment due for ${application.referenceId}`,
    body: `Your appointment is confirmed. ${formatMoney(total, currency)} is now due for your ${application.visaProductName} application.`,
    link: `/checkout/${application._id}`,
    dedupeKey,
    applicationId: application._id,
    emailData: {
      customerName: application.customerName,
      recipientName: application.customerName,
      referenceId: application.referenceId,
      destinationName: application.destinationName,
      visaProductName: application.visaProductName,
      amount: total,
      currency,
      payUrl,
    },
  });

  await notifyPartnerOfApplicationEvent(ctx, application, {
    type: NOTIFICATION_TYPES.PARTNER_PAYMENT_REQUESTED,
    title: `Payment due for ${application.referenceId}`,
    body: `${application.customerName} — ${formatMoney(total, currency)} is now due.`,
    dedupeKey: `partner:${dedupeKey}`,
    extra: {
      amount: total,
      currency,
      applicationUrl: `/partner/bookings/${application._id}`,
    },
  });

  return true;
}
