import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { AUDIT_ACTIONS, recordAudit } from "./audit";
import { notifyPartnerOfApplicationEvent, recountPartner } from "./partners";
import {
  APPLICATION_STATUS_CONFIG,
  type ApplicationStatus,
} from "../../lib/constants/statuses";
import { NOTIFICATION_TYPES, dedupeKeys } from "../../lib/constants/notifications";

/* ============================================================================
 * Shared status-change plumbing.
 *
 * Lives outside `applications.ts` so `documents.ts` (which `applications.ts`
 * already imports) can move a booking through the same helper without a
 * circular import.
 * ========================================================================== */

/** Insert one `statusHistory` row and return its id. */
export async function writeStatusHistory(
  ctx: MutationCtx,
  application: Doc<"applications">,
  toStatus: ApplicationStatus,
  opts: {
    fromStatus?: ApplicationStatus;
    note?: string;
    visibleToCustomer: boolean;
    changedBy?: Doc<"users"> | null;
  },
) {
  return await ctx.db.insert("statusHistory", {
    applicationId: application._id,
    userId: application.userId,
    fromStatus: opts.fromStatus,
    toStatus,
    note: opts.note,
    visibleToCustomer: opts.visibleToCustomer,
    changedBy: opts.changedBy?._id,
    changedByName: opts.changedBy?.fullName ?? "VisaDrive",
    createdAt: Date.now(),
  });
}

/** Active staff who should be told about a new booking. Bounded by `.take`. */
export async function notifiableStaff(ctx: MutationCtx): Promise<Doc<"users">[]> {
  const roles = ["manager", "admin", "super_admin"] as const;
  const batches = await Promise.all(
    roles.map((role) =>
      ctx.db
        .query("users")
        .withIndex("by_status_role", (q) =>
          q.eq("status", "active").eq("role", role),
        )
        .take(25),
    ),
  );
  return batches.flat();
}

/**
 * Move an application to `to`: patch, history row, audit, customer + partner
 * notifications and partner counters. Returns the new `statusHistory` id.
 */
export async function applyStatusChange(
  ctx: MutationCtx,
  args: {
    application: Doc<"applications">;
    to: ApplicationStatus;
    note?: string;
    visibleToCustomer: boolean;
    actor: Doc<"users">;
    force: boolean;
  },
) {
  const { application, to, actor } = args;
  const from = application.status as ApplicationStatus;
  const now = Date.now();

  const patch: Partial<Doc<"applications">> = { status: to, updatedAt: now };
  if (to === "completed") patch.completedAt = now;
  if (to === "cancelled") patch.cancelledAt = now;
  // Cancelling a draft closes it, exactly as `cancelMine` does.
  if (to === "cancelled" && application.isDraft) patch.isDraft = false;

  await ctx.db.patch(application._id, patch);

  const historyId = await writeStatusHistory(ctx, application, to, {
    fromStatus: from,
    note: args.note,
    visibleToCustomer: args.visibleToCustomer,
    changedBy: actor,
  });

  await recordAudit(ctx, {
    actor,
    action: AUDIT_ACTIONS.APPLICATION_STATUS_CHANGED,
    entityType: "application",
    entityId: application._id,
    summary: `${application.referenceId}: ${from} → ${to}`,
    before: { status: from },
    after: { status: to, note: args.note },
  });

  if (args.force) {
    // A forced move broke the state machine on purpose. It gets its own row so
    // "who overrode what" is answerable without diffing the whole audit log.
    await recordAudit(ctx, {
      actor,
      action: "application.status_forced",
      entityType: "application",
      entityId: application._id,
      summary: `${actor.fullName} forced ${application.referenceId} from ${from} to ${to}, bypassing the allowed transitions.`,
      before: { status: from },
      after: { status: to, note: args.note },
    });
  }

  if (args.visibleToCustomer) {
    const config = APPLICATION_STATUS_CONFIG[to];
    await ctx.scheduler.runAfter(0, internal.notifications.dispatch, {
      userId: application.userId,
      type: NOTIFICATION_TYPES.APPLICATION_STATUS_CHANGED,
      title: `${application.referenceId}: ${config.customerLabel}`,
      body: args.note?.trim() || config.description,
      link: `/dashboard/applications/${application._id}`,
      dedupeKey: dedupeKeys.applicationStatus(application._id, to),
      applicationId: application._id,
    });

    // The agent who placed a B2B booking gets their own copy, under its own
    // dedupe key — they are the one the traveller will phone. A no-op on a
    // direct booking, where `partnerId` is unset.
    await notifyPartnerOfApplicationEvent(ctx, application, {
      type:
        to === "completed"
          ? NOTIFICATION_TYPES.PARTNER_BOOKING_COMPLETED
          : NOTIFICATION_TYPES.PARTNER_BOOKING_STATUS_CHANGED,
      title: `${application.referenceId}: ${config.label}`,
      body: `${application.customerName} — ${args.note?.trim() || config.description}`,
      dedupeKey: dedupeKeys.partnerBookingStatus(application._id, to),
      statusLabel: config.label,
      reason: args.note?.trim(),
    });
  }

  // Volume and margin exclude cancelled bookings, so a cancellation from the
  // CRM has to move the partner's counters too.
  if (application.partnerId && (to === "cancelled" || to === "completed")) {
    await recountPartner(ctx, application.partnerId);
  }

  return historyId;
}
