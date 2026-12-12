import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation } from "./_generated/server";
import {
  assertNotManagedByAgent,
  authError,
  requireApplicationAccess,
  requireBookingEditor,
  requirePermission,
} from "./lib/auth";
import { AUDIT_ACTIONS, recordAudit } from "./lib/audit";
import {
  APPOINTMENT_CLOSED_STATUSES,
  dispatchPaymentRequest,
  notifyAppointmentEvent,
  type AppointmentState,
} from "./lib/appointments";
import { PERMISSIONS } from "../lib/constants/roles";
import { formatDate } from "../lib/helpers/format";
import {
  MIN_REJECTION_NOTE_LENGTH,
  checkDateWindow,
  istMidnight,
  validateAppointmentPreferences,
} from "../lib/helpers/appointment-dates";

/* ============================================================================
 * Appointment-first booking.
 *
 *   1. The applicant (customer, or the partner who placed the booking) submits
 *      with preferred dates. Nothing is paid yet.
 *   2. Staff confirm a date here. That tells the traveller (and the partner),
 *      and asks for payment.
 *   3. Payment runs through the existing Razorpay checkout (`payments.ts`).
 *
 * Confirming, rescheduling or cancelling never touches `application.status` —
 * the appointment is its own state machine, recorded in `statusHistory` as
 * customer-visible notes so the timeline still tells the story.
 * ========================================================================== */

const NOTE_MAX = 2000;

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

function isClosed(application: Doc<"applications">): boolean {
  return (APPOINTMENT_CLOSED_STATUSES as readonly string[]).includes(
    application.status,
  );
}

async function writeHistory(
  ctx: MutationCtx,
  application: Doc<"applications">,
  actor: Doc<"users">,
  note: string,
): Promise<void> {
  // Same status on both sides: this row is a timeline note, not a transition.
  await ctx.db.insert("statusHistory", {
    applicationId: application._id,
    userId: application.userId,
    fromStatus: application.status,
    toStatus: application.status,
    note,
    visibleToCustomer: true,
    changedBy: actor._id,
    changedByName: actor.fullName,
    createdAt: Date.now(),
  });
}

/** Staff context for an application: permission, then access to this row. */
async function requireStaffForApplication(
  ctx: MutationCtx,
  applicationId: Doc<"applications">["_id"],
) {
  await requirePermission(ctx, PERMISSIONS.APPOINTMENT_MANAGE);
  const access = await requireApplicationAccess(ctx, applicationId, {
    write: true,
  });
  if (!access.viaStaff) {
    authError("FORBIDDEN", "Only VisaDrive staff can manage appointments.");
  }
  return { user: access.user, application: access.application };
}

function blankAppointment(now: number): AppointmentState {
  return {
    preferredDates: [],
    unavailableDates: [],
    status: "awaiting_confirmation",
    version: 0,
    updatedAt: now,
  };
}

/** Validate dates and the rejection answer, and build the two patches. */
function buildPreferencePatch(
  application: Doc<"applications">,
  args: {
    preferredDates: number[];
    unavailableDates: number[];
    hasPreviousVisaRejection?: boolean;
    previousVisaRejectionNote?: string;
  },
  now: number,
) {
  const confirmed =
    application.appointment?.status === "confirmed"
      ? application.appointment.confirmedDate
      : undefined;

  const result = validateAppointmentPreferences({
    preferredDates: args.preferredDates,
    unavailableDates: args.unavailableDates,
    now,
    confirmedDate: confirmed,
  });
  if (!result.ok) fail(result.problem.code, result.problem.message);

  const trip: Partial<Doc<"applications">> = {};
  if (args.hasPreviousVisaRejection === true) {
    const note = (
      args.previousVisaRejectionNote ??
      application.previousVisaRejectionNote ??
      ""
    ).trim();
    if (note.length < MIN_REJECTION_NOTE_LENGTH) {
      fail(
        "REJECTION_NOTE_REQUIRED",
        "Tell us briefly about the previous visa rejection.",
      );
    }
    trip.hasPreviousVisaRejection = true;
    trip.previousVisaRejectionNote = note.slice(0, 1000);
  } else if (args.hasPreviousVisaRejection === false) {
    trip.hasPreviousVisaRejection = false;
    trip.previousVisaRejectionNote = undefined;
  }

  return { result, trip };
}

const preferencesArgs = {
  applicationId: v.id("applications"),
  preferredDates: v.array(v.number()),
  unavailableDates: v.array(v.number()),
  hasPreviousVisaRejection: v.optional(v.boolean()),
  previousVisaRejectionNote: v.optional(v.string()),
};

const preferencesReturns = v.object({
  savedAt: v.number(),
  preferredDates: v.array(v.number()),
  unavailableDates: v.array(v.number()),
});

/* -------------------------------------------------------------------------- */
/*                              applicant side                                */
/* -------------------------------------------------------------------------- */

/**
 * Save preferred / unavailable dates. Applicant side only (owner or placing
 * partner) — staff use `updateAppointmentPreferencesAsStaff`.
 *
 * Open while a draft, and after submit until staff confirm the date or money
 * has moved; after that `APPOINTMENT_LOCKED` and the office has to change it.
 */
export const setAppointmentPreferences = mutation({
  args: preferencesArgs,
  returns: preferencesReturns,
  handler: async (ctx, args) => {
    const { user, application, viaPartner, partner } = await requireBookingEditor(
      ctx,
      args.applicationId,
    );
    await assertNotManagedByAgent(ctx, application, viaPartner);

    if (
      application.appointment?.status === "confirmed" ||
      application.paymentStatus === "paid" ||
      application.paymentStatus === "partially_paid" ||
      (!application.isDraft && isClosed(application))
    ) {
      fail(
        "APPOINTMENT_LOCKED",
        "This appointment has been confirmed. Message the VisaDrive team to change it.",
      );
    }

    const now = Date.now();
    const { result, trip } = buildPreferencePatch(application, args, now);
    const existing = application.appointment ?? blankAppointment(now);

    await ctx.db.patch(application._id, {
      ...trip,
      appointment: {
        ...existing,
        preferredDates: result.preferredDates,
        unavailableDates: result.unavailableDates,
        // A cancelled appointment that the applicant re-plans is waiting again.
        status: "awaiting_confirmation",
        cancelledReason: undefined,
        updatedAt: now,
      },
      updatedAt: now,
    });

    if (!application.isDraft) {
      await recordAudit(ctx, {
        actor: user,
        action: AUDIT_ACTIONS.APPOINTMENT_PREFERENCES_UPDATED,
        entityType: "application",
        entityId: application._id,
        summary: `${
          viaPartner ? (partner?.agencyName ?? user.fullName) : user.fullName
        } updated appointment preferences on ${application.referenceId}`,
        before: {
          preferredDates: application.appointment?.preferredDates,
          unavailableDates: application.appointment?.unavailableDates,
        },
        after: {
          preferredDates: result.preferredDates,
          unavailableDates: result.unavailableDates,
        },
      });
    }

    return {
      savedAt: now,
      preferredDates: result.preferredDates,
      unavailableDates: result.unavailableDates,
    };
  },
});

/* -------------------------------------------------------------------------- */
/*                               staff controls                               */
/* -------------------------------------------------------------------------- */

/** Staff edit of the date lists, allowed even once the appointment is locked. */
export const updateAppointmentPreferencesAsStaff = mutation({
  args: preferencesArgs,
  returns: preferencesReturns,
  handler: async (ctx, args) => {
    const { user, application } = await requireStaffForApplication(
      ctx,
      args.applicationId,
    );

    const now = Date.now();
    const { result, trip } = buildPreferencePatch(application, args, now);
    const existing = application.appointment ?? blankAppointment(now);

    await ctx.db.patch(application._id, {
      ...trip,
      appointment: {
        ...existing,
        preferredDates: result.preferredDates,
        unavailableDates: result.unavailableDates,
        updatedAt: now,
      },
      updatedAt: now,
    });

    await recordAudit(ctx, {
      actor: user,
      action: AUDIT_ACTIONS.APPOINTMENT_PREFERENCES_UPDATED,
      entityType: "application",
      entityId: application._id,
      summary: `${user.fullName} edited appointment dates on ${application.referenceId}`,
      before: {
        preferredDates: application.appointment?.preferredDates,
        unavailableDates: application.appointment?.unavailableDates,
      },
      after: {
        preferredDates: result.preferredDates,
        unavailableDates: result.unavailableDates,
      },
    });

    return {
      savedAt: now,
      preferredDates: result.preferredDates,
      unavailableDates: result.unavailableDates,
    };
  },
});

function requireUsableDate(
  raw: number,
  appointment: AppointmentState | undefined,
  now: number,
): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    fail("INVALID_DATE", "That is not a valid date.");
  }
  const date = istMidnight(raw);
  const problem = checkDateWindow(date, now);
  if (problem) fail(problem.code, problem.message);
  if (appointment?.unavailableDates.includes(date)) {
    fail(
      "DATE_UNAVAILABLE",
      "The customer marked that date as unavailable. Pick another, or edit their unavailable dates first.",
    );
  }
  return date;
}

/**
 * Fix the appointment date and ask for payment.
 *
 * The date may be outside the customer's preferred list (staff know what the
 * embassy actually has) but never one they marked unavailable. `note` is an
 * INTERNAL note — it is stored as `staffNote`, not shown to the customer.
 */
export const confirmAppointment = mutation({
  args: {
    applicationId: v.id("applications"),
    date: v.number(),
    note: v.optional(v.string()),
  },
  returns: v.object({
    version: v.number(),
    confirmedDate: v.number(),
    paymentRequested: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const { user, application } = await requireStaffForApplication(
      ctx,
      args.applicationId,
    );

    if (application.isDraft || isClosed(application)) {
      fail(
        "APPOINTMENT_NOT_ALLOWED",
        "An appointment can only be confirmed on a submitted, open application.",
      );
    }
    if (application.appointment?.status === "confirmed") {
      fail(
        "ALREADY_CONFIRMED",
        "This appointment is already confirmed. Use reschedule to move it.",
      );
    }

    const now = Date.now();
    const date = requireUsableDate(args.date, application.appointment, now);
    const base = application.appointment ?? blankAppointment(now);
    const version = base.version + 1;
    const note = args.note?.trim().slice(0, NOTE_MAX);

    await ctx.db.patch(application._id, {
      appointment: {
        ...base,
        status: "confirmed",
        confirmedDate: date,
        confirmedAt: now,
        confirmedBy: user._id,
        cancelledReason: undefined,
        staffNote: note || base.staffNote,
        version,
        updatedAt: now,
      },
      updatedAt: now,
    });

    const updated = (await ctx.db.get(application._id))!;

    await writeHistory(
      ctx,
      updated,
      user,
      `Appointment confirmed for ${formatDate(date, "long")}`,
    );
    await recordAudit(ctx, {
      actor: user,
      action: AUDIT_ACTIONS.APPOINTMENT_CONFIRMED,
      entityType: "application",
      entityId: application._id,
      summary: `${user.fullName} confirmed the appointment for ${application.referenceId} on ${formatDate(date, "long")}`,
      before: { status: application.appointment?.status ?? null },
      after: { status: "confirmed", confirmedDate: date, version },
    });

    await notifyAppointmentEvent(ctx, updated, {
      kind: "confirmed",
      version,
      date,
    });

    // Payment follows the confirmation. Dedupe key carries the version, so a
    // re-confirmation after a cancel asks again but a retry does not.
    const paymentRequested = await dispatchPaymentRequest(ctx, updated, version);
    if (paymentRequested) {
      await recordAudit(ctx, {
        actor: user,
        action: AUDIT_ACTIONS.PAYMENT_REQUEST_SENT,
        entityType: "application",
        entityId: application._id,
        summary: `Payment request sent for ${application.referenceId} after appointment confirmation`,
        after: { total: updated.pricing.total, version },
      });
    }

    return { version, confirmedDate: date, paymentRequested };
  },
});

/** Move a confirmed appointment. Allowed even after payment; payment is untouched. */
export const rescheduleAppointment = mutation({
  args: {
    applicationId: v.id("applications"),
    date: v.number(),
    reason: v.string(),
  },
  returns: v.object({ version: v.number(), confirmedDate: v.number() }),
  handler: async (ctx, args) => {
    const { user, application } = await requireStaffForApplication(
      ctx,
      args.applicationId,
    );

    const current = application.appointment;
    if (!current || current.status !== "confirmed" || current.confirmedDate === undefined) {
      fail(
        "APPOINTMENT_NOT_CONFIRMED",
        "Only a confirmed appointment can be rescheduled.",
      );
    }
    const reason = args.reason.trim().slice(0, NOTE_MAX);
    if (!reason) fail("REASON_REQUIRED", "Give the customer a reason for the change.");

    const now = Date.now();
    const date = requireUsableDate(args.date, current, now);
    if (date === current.confirmedDate) {
      fail("DATE_UNCHANGED", "That is already the appointment date.");
    }

    const version = current.version + 1;
    await ctx.db.patch(application._id, {
      appointment: {
        ...current,
        confirmedDate: date,
        confirmedAt: now,
        confirmedBy: user._id,
        version,
        updatedAt: now,
      },
      updatedAt: now,
    });

    const updated = (await ctx.db.get(application._id))!;
    await writeHistory(
      ctx,
      updated,
      user,
      `Appointment rescheduled from ${formatDate(current.confirmedDate, "long")} to ${formatDate(date, "long")}. ${reason}`,
    );
    await recordAudit(ctx, {
      actor: user,
      action: AUDIT_ACTIONS.APPOINTMENT_RESCHEDULED,
      entityType: "application",
      entityId: application._id,
      summary: `${user.fullName} rescheduled the appointment for ${application.referenceId} to ${formatDate(date, "long")}`,
      before: { confirmedDate: current.confirmedDate, version: current.version },
      after: { confirmedDate: date, version, reason },
    });
    await notifyAppointmentEvent(ctx, updated, {
      kind: "rescheduled",
      version,
      date,
      reason,
    });

    return { version, confirmedDate: date };
  },
});

/**
 * Cancel the appointment. Does NOT cancel the application or refund anything;
 * the customer can propose new dates (unless already paid) and staff re-confirm.
 */
export const cancelAppointment = mutation({
  args: { applicationId: v.id("applications"), reason: v.string() },
  returns: v.object({ version: v.number() }),
  handler: async (ctx, args) => {
    const { user, application } = await requireStaffForApplication(
      ctx,
      args.applicationId,
    );

    const current = application.appointment;
    if (!current || current.status === "cancelled") {
      fail("NOTHING_TO_CANCEL", "There is no active appointment to cancel.");
    }
    const reason = args.reason.trim().slice(0, NOTE_MAX);
    if (!reason) fail("REASON_REQUIRED", "Give the customer a reason for the cancellation.");

    const now = Date.now();
    const version = current.version + 1;
    await ctx.db.patch(application._id, {
      appointment: {
        ...current,
        status: "cancelled",
        confirmedDate: undefined,
        confirmedAt: undefined,
        confirmedBy: undefined,
        cancelledReason: reason,
        version,
        updatedAt: now,
      },
      updatedAt: now,
    });

    const updated = (await ctx.db.get(application._id))!;
    await writeHistory(ctx, updated, user, `Appointment cancelled. ${reason}`);
    await recordAudit(ctx, {
      actor: user,
      action: AUDIT_ACTIONS.APPOINTMENT_CANCELLED,
      entityType: "application",
      entityId: application._id,
      summary: `${user.fullName} cancelled the appointment for ${application.referenceId}`,
      before: { status: current.status, confirmedDate: current.confirmedDate },
      after: { status: "cancelled", version, reason },
    });
    await notifyAppointmentEvent(ctx, updated, {
      kind: "cancelled",
      version,
      reason,
    });

    return { version };
  },
});

/** Internal-only note on the appointment. Never returned to customers or partners. */
export const setAppointmentStaffNote = mutation({
  args: { applicationId: v.id("applications"), note: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { user, application } = await requireStaffForApplication(
      ctx,
      args.applicationId,
    );

    const current = application.appointment;
    if (!current) {
      fail("NO_APPOINTMENT", "This booking has no appointment record yet.");
    }
    const note = args.note.trim().slice(0, NOTE_MAX);
    const now = Date.now();

    await ctx.db.patch(application._id, {
      appointment: { ...current, staffNote: note || undefined, updatedAt: now },
      updatedAt: now,
    });
    await recordAudit(ctx, {
      actor: user,
      action: AUDIT_ACTIONS.APPOINTMENT_NOTE_UPDATED,
      entityType: "application",
      entityId: application._id,
      summary: `${user.fullName} updated the internal appointment note on ${application.referenceId}`,
      before: { staffNote: current.staffNote },
      after: { staffNote: note || null },
    });
    return null;
  },
});
