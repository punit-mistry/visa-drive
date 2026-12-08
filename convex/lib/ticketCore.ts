import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { recordAudit } from "./audit";
import { generateReference } from "./references";
import { NOTIFICATION_TYPES } from "../../lib/constants/notifications";
import { PERMISSIONS } from "../../lib/constants/roles";
import {
  ACTIVE_TICKET_STATUSES,
  TICKET_CUSTOMER_TYPE_LABELS,
  ticketCategoryLabel,
  type TicketPriority,
} from "../../lib/constants/tickets";
import { normaliseWhatsAppNumber } from "../../lib/whatsapp/client";

/* ============================================================================
 * Support-ticket building blocks shared by the WhatsApp bot, the staff
 * mutations in `supportTickets.ts` and `processMessage`.
 *
 * Nothing here checks a permission: callers do that before they get here.
 * ========================================================================== */

/**
 * The one identity rule for WhatsApp: a booking is "the sender's" only when it
 * exists, is not a draft, and its stored phone normalises EXACTLY to the
 * sender's waId (country code included - the same last ten digits under another
 * country code is a different person). Used by the status lookup and by
 * ticket creation so the two can never disagree.
 */
export async function findVerifiedApplication(
  ctx: QueryCtx | MutationCtx,
  reference: string,
  waId: string,
): Promise<Doc<"applications"> | null> {
  const application = await ctx.db
    .query("applications")
    .withIndex("by_referenceId", (q) => q.eq("referenceId", reference))
    .first();
  const stored = normaliseWhatsAppNumber(application?.customerPhone);
  if (!application || application.isDraft || !stored || stored !== waId) return null;
  return application;
}

export function ticketSearchText(input: {
  referenceId: string;
  bookingReference?: string;
  subject: string;
}): string {
  return `${input.referenceId} ${input.bookingReference ?? ""} ${input.subject}`
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export async function recordTicketEvent(
  ctx: MutationCtx,
  ticketId: Id<"supportTickets">,
  input: {
    kind: string;
    actor: Doc<"users"> | null;
    /** Shown in the activity timeline. Never a customer's message text. */
    summary: string;
    actorName?: string;
    now?: number;
  },
): Promise<void> {
  await ctx.db.insert("supportTicketEvents", {
    ticketId,
    kind: input.kind,
    actorUserId: input.actor?._id,
    actorName: input.actor?.fullName ?? input.actorName ?? "System",
    summary: input.summary,
    createdAt: input.now ?? Date.now(),
  });
}

export interface CreateTicketInput {
  customerType: "b2c" | "b2b";
  /** A `TicketCategoryId`. */
  category: string;
  description: string;
  bookingReference?: string;
  applicationId?: Id<"applications">;
  userId?: Id<"users">;
  partnerId?: Id<"partners">;
  whatsappContactId?: Id<"whatsappContacts">;
  conversationId?: Id<"conversations">;
  identityVerified: boolean;
  source: "whatsapp" | "admin" | "portal";
  priority?: TicketPriority;
  subject?: string;
  isDemo?: boolean;
  /** The staff member creating it; null for the bot. */
  actor: Doc<"users"> | null;
  now: number;
}

function clean(value: string, max: number): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, max);
}

/**
 * Insert a ticket, its "created" event and its audit row, and queue the staff
 * notification. One path for the bot and for `createManual`.
 */
export async function createTicketCore(
  ctx: MutationCtx,
  input: CreateTicketInput,
): Promise<{ ticketId: Id<"supportTickets">; referenceId: string }> {
  const referenceId = await generateReference(ctx, "ticket", input.now);
  const categoryLabel = ticketCategoryLabel(input.category);
  const description = clean(input.description, 1000);
  const subject =
    clean(input.subject ?? "", 140) ||
    clean(`${categoryLabel}: ${description.replace(/\s+/g, " ")}`, 120);

  const ticketId = await ctx.db.insert("supportTickets", {
    referenceId,
    customerType: input.customerType,
    status: "open",
    priority: input.priority ?? "medium",
    category: input.category,
    subject,
    description,
    bookingReference: input.bookingReference,
    applicationId: input.applicationId,
    userId: input.userId,
    partnerId: input.partnerId,
    whatsappContactId: input.whatsappContactId,
    conversationId: input.conversationId,
    identityVerified: input.identityVerified,
    source: input.source,
    isDemo: input.isDemo,
    searchText: ticketSearchText({
      referenceId,
      bookingReference: input.bookingReference,
      subject,
    }),
    createdAt: input.now,
    updatedAt: input.now,
    lastActivityAt: input.now,
  });

  const typeLabel = TICKET_CUSTOMER_TYPE_LABELS[input.customerType];
  await recordTicketEvent(ctx, ticketId, {
    kind: "created",
    actor: input.actor,
    actorName: input.source === "whatsapp" ? "WhatsApp assistant" : undefined,
    summary: `Ticket created from ${input.source === "whatsapp" ? "WhatsApp" : "the admin console"} (${typeLabel}, ${categoryLabel})`,
    now: input.now,
  });

  await recordAudit(ctx, {
    actor: input.actor,
    action: "ticket.created",
    entityType: "ticket",
    entityId: ticketId,
    summary: `Support ticket ${referenceId} created (${input.source})`,
    after: { customerType: input.customerType, category: input.category, source: input.source },
  });

  await ctx.scheduler.runAfter(0, internal.notifications.dispatchToStaff, {
    permission: PERMISSIONS.TICKET_VIEW,
    type: NOTIFICATION_TYPES.TICKET_CREATED,
    title: `New support ticket ${referenceId}`,
    body: `${typeLabel} ticket about "${categoryLabel}" was raised${input.source === "whatsapp" ? " on WhatsApp" : ""}.`,
    link: `/admin/tickets/${ticketId}`,
    // `dispatchToStaff` appends ":<staffUserId>" -> ticket:{id}:created:staff:{userId}
    dedupeKeyPrefix: `ticket:${ticketId}:created:staff`,
    conversationId: input.conversationId,
    excludeUserId: input.actor?._id,
  });

  return { ticketId, referenceId };
}

/**
 * A customer wrote on WhatsApp: every still-open ticket of that contact gets
 * its activity clock bumped and a "customer_message" event. Bounded.
 */
export async function bumpOpenTicketsOnInbound(
  ctx: MutationCtx,
  contactId: Id<"whatsappContacts">,
  customerName: string,
  now: number,
): Promise<void> {
  const tickets = await ctx.db
    .query("supportTickets")
    .withIndex("by_whatsappContactId", (q) => q.eq("whatsappContactId", contactId))
    .order("desc")
    .take(25);
  for (const ticket of tickets) {
    if (!ACTIVE_TICKET_STATUSES.includes(ticket.status)) continue;
    await ctx.db.patch(ticket._id, { lastActivityAt: now, updatedAt: now });
    await recordTicketEvent(ctx, ticket._id, {
      kind: "customer_message",
      actor: null,
      actorName: customerName,
      summary: "Customer sent a WhatsApp message",
      now,
    });
  }
}
