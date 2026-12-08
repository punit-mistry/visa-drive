import { ConvexError, v } from "convex/values";
import {
  paginationOptsValidator,
  type ExpressionOrValue,
  type FilterBuilder,
  type NamedTableInfo,
} from "convex/server";
import { internal } from "./_generated/api";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requirePermission } from "./lib/auth";
import { appendInternalNote } from "./lib/messaging";
import { createTicketCore, recordTicketEvent } from "./lib/ticketCore";
import { replyBlock, sendStaffWhatsAppReply } from "./lib/whatsappReply";
import { NOTIFICATION_TYPES } from "../lib/constants/notifications";
import { PERMISSIONS, isStaffRole } from "../lib/constants/roles";
import {
  ACTIVE_TICKET_STATUSES,
  TICKET_CATEGORIES,
  TICKET_DESCRIPTION_MAX,
  TICKET_DESCRIPTION_MIN,
  TICKET_STATUSES,
  TICKET_STATUS_CONFIG,
  TICKET_STATUS_TRANSITIONS,
  type TicketPriority,
  type TicketStatus,
} from "../lib/constants/tickets";
import { normaliseWhatsAppNumber } from "../lib/whatsapp/client";

/* ============================================================================
 * Support tickets: staff surface (WhatsApp bot tickets are created by
 * `convex/whatsapp.ts`, which shares `lib/ticketCore.ts`).
 *
 * Every function starts with a permission helper. A role or user id arriving
 * as an argument is never trusted.
 *   ticket:view    read the queue, a ticket and its conversation   support_agent+
 *   ticket:manage  reply, status, priority, notes, log a ticket    support_agent+
 *   ticket:assign  assign / unassign                               manager+
 *
 * Every state change writes a `supportTicketEvents` row and an audit row.
 * Internal notes are staff-only: they are never queued to WhatsApp.
 * ========================================================================== */

const statusValidator = v.union(
  v.literal("open"),
  v.literal("in_progress"),
  v.literal("waiting_for_customer"),
  v.literal("resolved"),
  v.literal("closed"),
);
const priorityValidator = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
  v.literal("urgent"),
);
const customerTypeValidator = v.union(v.literal("b2c"), v.literal("b2b"));

const STATS_CAP = 500;
const MAX_NOTE_LENGTH = 2000;
const BOOKING_REFERENCE = /^VD-\d{4}-\d{4,5}$/;

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

async function loadTicket(
  ctx: QueryCtx | MutationCtx,
  ticketId: Id<"supportTickets">,
): Promise<Doc<"supportTickets">> {
  const ticket = await ctx.db.get(ticketId);
  if (!ticket) return fail("NOT_FOUND", "Ticket not found.");
  return ticket;
}

function clean(value: string, max: number): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, max);
}

type TicketFilterBuilder = FilterBuilder<NamedTableInfo<DataModel, "supportTickets">>;

/** Equality filters for whatever the chosen index did not already cover. */
function residualFilter(
  q: TicketFilterBuilder,
  f: { status?: TicketStatus; customerType?: "b2c" | "b2b"; priority?: TicketPriority },
): ExpressionOrValue<boolean> {
  const conds: ExpressionOrValue<boolean>[] = [];
  if (f.status) conds.push(q.eq(q.field("status"), f.status));
  if (f.customerType) conds.push(q.eq(q.field("customerType"), f.customerType));
  if (f.priority) conds.push(q.eq(q.field("priority"), f.priority));
  if (conds.length === 0) return true;
  return conds.length === 1 ? conds[0] : q.and(...conds);
}

/* -------------------------------------------------------------------------- */
/*                                    reads                                   */
/* -------------------------------------------------------------------------- */

export const listForAdmin = query({
  args: {
    paginationOpts: paginationOptsValidator,
    status: v.optional(statusValidator),
    customerType: v.optional(customerTypeValidator),
    priority: v.optional(priorityValidator),
    /** "me" or a user id. */
    assignedTo: v.optional(v.string()),
    /** Matches reference, booking reference and subject (search index). */
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_VIEW);

    let assigneeId: Id<"users"> | undefined;
    if (args.assignedTo) {
      if (args.assignedTo === "me") {
        assigneeId = staff.user._id;
      } else {
        const normalised = ctx.db.normalizeId("users", args.assignedTo);
        if (!normalised) return fail("VALIDATION", "Choose a valid staff member.");
        assigneeId = normalised;
      }
    }

    const term = args.search?.trim().toLowerCase().slice(0, 100);
    const { status, customerType, priority } = args;

    let result;
    if (term) {
      result = await ctx.db
        .query("supportTickets")
        .withSearchIndex("search_tickets", (q) => {
          let s = q.search("searchText", term);
          if (status) s = s.eq("status", status);
          if (customerType) s = s.eq("customerType", customerType);
          if (priority) s = s.eq("priority", priority);
          if (assigneeId) s = s.eq("assignedTo", assigneeId);
          return s;
        })
        .paginate(args.paginationOpts);
    } else if (assigneeId) {
      const assignee = assigneeId;
      result = await ctx.db
        .query("supportTickets")
        .withIndex("by_assignedTo_lastActivity", (q) => q.eq("assignedTo", assignee))
        .order("desc")
        .filter((q) => residualFilter(q, { status, customerType, priority }))
        .paginate(args.paginationOpts);
    } else if (status) {
      result = await ctx.db
        .query("supportTickets")
        .withIndex("by_status_lastActivity", (q) => q.eq("status", status))
        .order("desc")
        .filter((q) => residualFilter(q, { customerType, priority }))
        .paginate(args.paginationOpts);
    } else if (customerType) {
      result = await ctx.db
        .query("supportTickets")
        .withIndex("by_customerType_lastActivity", (q) => q.eq("customerType", customerType))
        .order("desc")
        .filter((q) => residualFilter(q, { priority }))
        .paginate(args.paginationOpts);
    } else {
      result = await ctx.db
        .query("supportTickets")
        .withIndex("by_lastActivity")
        .order("desc")
        .filter((q) => residualFilter(q, { priority }))
        .paginate(args.paginationOpts);
    }

    const names = new Map<Id<"users">, string>();
    const page = await Promise.all(
      result.page.map(async (ticket) => {
        let assigneeName: string | null = null;
        if (ticket.assignedTo) {
          const cached = names.get(ticket.assignedTo);
          if (cached !== undefined) {
            assigneeName = cached;
          } else {
            const user = await ctx.db.get(ticket.assignedTo);
            assigneeName = user?.fullName ?? "Unknown";
            names.set(ticket.assignedTo, assigneeName);
          }
        }
        // The description can hold anything the customer typed; the list shows
        // the subject only.
        const { description: _description, searchText: _searchText, ...rest } = ticket;
        void _description;
        void _searchText;
        return { ...rest, assigneeName };
      }),
    );
    return { ...result, page };
  },
});

export const getForAdmin = query({
  args: { ticketId: v.id("supportTickets") },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_VIEW);
    // A missing ticket is `null` (not a throw) so the page can show a friendly state.
    const ticket = await ctx.db.get(args.ticketId);
    if (!ticket) return null;

    // Newest 200 events, shown oldest first.
    const events = (
      await ctx.db
        .query("supportTicketEvents")
        .withIndex("by_ticket", (q) => q.eq("ticketId", ticket._id))
        .order("desc")
        .take(200)
    ).reverse();

    const assignee = ticket.assignedTo ? await ctx.db.get(ticket.assignedTo) : null;

    // Linked records are summarised only when the viewer could read them anyway.
    let application: {
      _id: Id<"applications">;
      referenceId: string;
      status: Doc<"applications">["status"];
      destinationName: string;
      visaProductName: string;
      customerName: string;
      appointment: {
        status: "awaiting_confirmation" | "confirmed" | "cancelled";
        confirmedDate: number | null;
        preferredDates: number[];
      } | null;
    } | null = null;
    if (ticket.applicationId && staff.permissions.has(PERMISSIONS.APPLICATION_VIEW_ALL)) {
      const app = await ctx.db.get(ticket.applicationId);
      if (app) {
        application = {
          _id: app._id,
          referenceId: app.referenceId,
          status: app.status,
          destinationName: app.destinationName,
          visaProductName: app.visaProductName,
          customerName: app.customerName,
          appointment: app.appointment
            ? {
                status: app.appointment.status,
                confirmedDate: app.appointment.confirmedDate ?? null,
                preferredDates: app.appointment.preferredDates,
              }
            : null,
        };
      }
    }

    let partner: {
      _id: Id<"partners">;
      partnerCode: string;
      agencyName: string;
      status: Doc<"partners">["status"];
    } | null = null;
    if (ticket.partnerId && staff.permissions.has(PERMISSIONS.PARTNER_VIEW)) {
      const row = await ctx.db.get(ticket.partnerId);
      if (row) {
        partner = {
          _id: row._id,
          partnerCode: row.partnerCode,
          agencyName: row.agencyName,
          status: row.status,
        };
      }
    }

    // The WhatsApp thread. Staff see internal notes too; newest 300, oldest first.
    let conversation: { _id: Id<"conversations">; subject: string } | null = null;
    let contact: {
      waId: string;
      optedOut: boolean;
      humanHandoff: boolean;
      isDemo: boolean;
      lastInboundAt: number | null;
    } | null = null;
    let messages: Doc<"messages">[] = [];
    let replyBlocked: { code: string; message: string } | null = null;
    if (ticket.conversationId) {
      const conv = await ctx.db.get(ticket.conversationId);
      if (conv) {
        conversation = { _id: conv._id, subject: conv.subject };
        messages = (
          await ctx.db
            .query("messages")
            .withIndex("by_conversation_created", (q) => q.eq("conversationId", conv._id))
            .order("desc")
            .take(300)
        ).reverse();
        const contactRow = conv.whatsappContactId ? await ctx.db.get(conv.whatsappContactId) : null;
        if (contactRow) {
          contact = {
            waId: contactRow.waId,
            optedOut: contactRow.optedOut,
            humanHandoff: contactRow.humanHandoff,
            isDemo: contactRow.isDemo,
            lastInboundAt: contactRow.lastInboundAt ?? null,
          };
          // Computed with the same policy the send path enforces, so the
          // composer can start disabled with the reason.
          replyBlocked = replyBlock(contactRow);
        } else {
          replyBlocked = { code: "NO_CONTACT", message: "The WhatsApp contact for this ticket no longer exists." };
        }
      }
    }

    return {
      ticket,
      assigneeName: assignee?.fullName ?? null,
      events,
      application,
      partner,
      conversation,
      contact,
      messages,
      replyBlocked,
    };
  },
});

export const stats = query({
  args: {},
  handler: async (ctx) => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_VIEW);

    const byStatus: Record<TicketStatus, number> = {
      open: 0,
      in_progress: 0,
      waiting_for_customer: 0,
      resolved: 0,
      closed: 0,
    };
    const byCustomerType = { b2c: 0, b2b: 0 };
    let assignedToMe = 0;
    let unassigned = 0;
    let urgent = 0;
    let capped = false;

    for (const status of TICKET_STATUSES) {
      const rows = await ctx.db
        .query("supportTickets")
        .withIndex("by_status_lastActivity", (q) => q.eq("status", status))
        .order("desc")
        .take(STATS_CAP + 1);
      if (rows.length > STATS_CAP) {
        capped = true;
        rows.pop();
      }
      byStatus[status] = rows.length;
      if (!ACTIVE_TICKET_STATUSES.includes(status)) continue;
      for (const row of rows) {
        byCustomerType[row.customerType] += 1;
        if (row.assignedTo === staff.user._id) assignedToMe += 1;
        if (!row.assignedTo) unassigned += 1;
        if (row.priority === "urgent") urgent += 1;
      }
    }
    // byCustomerType, assignedToMe, unassigned and urgent count ACTIVE tickets.
    return { byStatus, byCustomerType, assignedToMe, unassigned, urgent, capped };
  },
});

/* -------------------------------------------------------------------------- */
/*                                   writes                                   */
/* -------------------------------------------------------------------------- */

export const updateStatus = mutation({
  args: {
    ticketId: v.id("supportTickets"),
    status: statusValidator,
    note: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_MANAGE);
    const ticket = await loadTicket(ctx, args.ticketId);

    if (ticket.status === args.status) {
      return fail("VALIDATION", "The ticket already has that status.");
    }
    if (!TICKET_STATUS_TRANSITIONS[ticket.status].includes(args.status)) {
      return fail(
        "INVALID_TRANSITION",
        `A ${TICKET_STATUS_CONFIG[ticket.status].label.toLowerCase()} ticket cannot be moved to ${TICKET_STATUS_CONFIG[args.status].label.toLowerCase()}.`,
      );
    }
    const note = args.note ? clean(args.note, 500) : "";
    await applyStatus(ctx, ticket, args.status, staff.user, note);
    return null;
  },
});

/** Patch + event + audit for one status change. Shared with the first reply. */
async function applyStatus(
  ctx: MutationCtx,
  ticket: Doc<"supportTickets">,
  status: TicketStatus,
  actor: Doc<"users">,
  note: string,
  reason?: string,
): Promise<void> {
  const now = Date.now();
  const reopening = status === "open" && (ticket.status === "resolved" || ticket.status === "closed");
  await ctx.db.patch(ticket._id, {
    status,
    updatedAt: now,
    lastActivityAt: now,
    ...(status === "resolved" ? { resolvedAt: now, closedAt: undefined } : {}),
    ...(status === "closed" ? { closedAt: now } : {}),
    ...(reopening ? { resolvedAt: undefined, closedAt: undefined } : {}),
  });

  const from = TICKET_STATUS_CONFIG[ticket.status].label;
  const to = TICKET_STATUS_CONFIG[status].label;
  await recordTicketEvent(ctx, ticket._id, {
    kind: reopening ? "reopened" : "status_changed",
    actor,
    summary: `${reopening ? "Reopened" : "Status changed"} from ${from} to ${to}${reason ? ` (${reason})` : ""}${note ? `: ${note}` : ""}`,
    now,
  });
  await recordAudit(ctx, {
    actor,
    action: "ticket.status_changed",
    entityType: "ticket",
    entityId: ticket._id,
    summary: `Ticket ${ticket.referenceId} status changed from ${from} to ${to}`,
    before: { status: ticket.status },
    after: { status },
  });
}

export const updatePriority = mutation({
  args: { ticketId: v.id("supportTickets"), priority: priorityValidator },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_MANAGE);
    const ticket = await loadTicket(ctx, args.ticketId);
    if (ticket.priority === args.priority) return null;

    const now = Date.now();
    await ctx.db.patch(ticket._id, { priority: args.priority, updatedAt: now, lastActivityAt: now });
    await recordTicketEvent(ctx, ticket._id, {
      kind: "priority_changed",
      actor: staff.user,
      summary: `Priority changed from ${ticket.priority} to ${args.priority}`,
      now,
    });
    await recordAudit(ctx, {
      actor: staff.user,
      action: "ticket.priority_changed",
      entityType: "ticket",
      entityId: ticket._id,
      summary: `Ticket ${ticket.referenceId} priority changed from ${ticket.priority} to ${args.priority}`,
      before: { priority: ticket.priority },
      after: { priority: args.priority },
    });
    return null;
  },
});

export const assign = mutation({
  args: { ticketId: v.id("supportTickets"), staffId: v.union(v.id("users"), v.null()) },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_ASSIGN);
    const ticket = await loadTicket(ctx, args.ticketId);

    let targetName = "nobody";
    if (args.staffId) {
      const target = await ctx.db.get(args.staffId);
      if (!target || target.status !== "active" || !isStaffRole(target.role)) {
        return fail("VALIDATION", "Choose an active staff member.");
      }
      const profile = await ctx.db
        .query("staffProfiles")
        .withIndex("by_userId", (q) => q.eq("userId", target._id))
        .unique();
      if (profile && !profile.isActive) return fail("VALIDATION", "Choose an active staff member.");
      targetName = target.fullName;
    }
    if ((ticket.assignedTo ?? null) === args.staffId) return null;

    const now = Date.now();
    await ctx.db.patch(ticket._id, {
      assignedTo: args.staffId ?? undefined,
      updatedAt: now,
      lastActivityAt: now,
    });
    await recordTicketEvent(ctx, ticket._id, {
      kind: "assigned",
      actor: staff.user,
      summary: args.staffId ? `Assigned to ${targetName}` : "Unassigned",
      now,
    });
    await recordAudit(ctx, {
      actor: staff.user,
      action: "ticket.assigned",
      entityType: "ticket",
      entityId: ticket._id,
      summary: args.staffId
        ? `Ticket ${ticket.referenceId} assigned to ${targetName}`
        : `Ticket ${ticket.referenceId} unassigned`,
      before: { assignedTo: ticket.assignedTo ?? null },
      after: { assignedTo: args.staffId },
    });

    if (args.staffId && args.staffId !== staff.user._id) {
      await ctx.scheduler.runAfter(0, internal.notifications.dispatch, {
        userId: args.staffId,
        type: NOTIFICATION_TYPES.TICKET_ASSIGNED,
        title: `Ticket ${ticket.referenceId} assigned to you`,
        body: `${staff.user.fullName} assigned you a support ticket.`,
        link: `/admin/tickets/${ticket._id}`,
        // `now` is part of the key: assigning A -> B -> A is a new event.
        dedupeKey: `ticket:${ticket._id}:assigned:${args.staffId}:${now}`,
      });
    }
    return null;
  },
});

export const addInternalNote = mutation({
  args: { ticketId: v.id("supportTickets"), body: v.string() },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_MANAGE);
    const ticket = await loadTicket(ctx, args.ticketId);
    const body = clean(args.body, MAX_NOTE_LENGTH + 1);
    if (body.length < 1 || body.length > MAX_NOTE_LENGTH) {
      return fail("VALIDATION", `A note must be between 1 and ${MAX_NOTE_LENGTH} characters.`);
    }

    const now = Date.now();
    await ctx.db.patch(ticket._id, { updatedAt: now, lastActivityAt: now });
    // The timeline row is the source of truth for the note...
    await recordTicketEvent(ctx, ticket._id, { kind: "note", actor: staff.user, summary: body, now });

    // ...and it is mirrored into the WhatsApp thread as an INTERNAL message so
    // colleagues reading the inbox see it. `appendInternalNote` never touches
    // the preview or unread counters, and nothing here is queued to WhatsApp.
    if (ticket.conversationId) {
      const conversation = await ctx.db.get(ticket.conversationId);
      if (conversation) {
        await appendInternalNote(ctx, conversation, {
          authorUserId: staff.user._id,
          authorName: staff.user.fullName,
          body: `[${ticket.referenceId}] ${body}`,
        });
      }
    }

    await recordAudit(ctx, {
      actor: staff.user,
      action: "ticket.note_added",
      entityType: "ticket",
      entityId: ticket._id,
      summary: `Added an internal note to ticket ${ticket.referenceId}`,
    });
    return null;
  },
});

export const replyViaWhatsApp = mutation({
  args: { ticketId: v.id("supportTickets"), body: v.string() },
  returns: v.object({ messageId: v.id("messages") }),
  handler: async (ctx, args): Promise<{ messageId: Id<"messages"> }> => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_MANAGE);
    const ticket = await loadTicket(ctx, args.ticketId);

    const conversation = ticket.conversationId ? await ctx.db.get(ticket.conversationId) : null;
    const contact = conversation?.whatsappContactId
      ? await ctx.db.get(conversation.whatsappContactId)
      : null;
    if (!conversation || !contact) {
      return fail("NO_CONVERSATION", "This ticket has no WhatsApp conversation to reply in.");
    }

    // Same gates as the inbox: opted out, demo allow-list, 24-hour window.
    // Outside the window a reply is refused with WINDOW_CLOSED: no approved
    // Meta templates are wired. Approved templates are a production requirement.
    const messageId = await sendStaffWhatsAppReply(ctx, {
      staff: staff.user,
      conversation,
      contact,
      body: args.body,
    });

    const now = Date.now();
    await ctx.db.patch(ticket._id, { updatedAt: now, lastActivityAt: now });
    await recordTicketEvent(ctx, ticket._id, {
      kind: "replied",
      actor: staff.user,
      summary: "Replied to the customer on WhatsApp",
      now,
    });
    await recordAudit(ctx, {
      actor: staff.user,
      action: "ticket.replied",
      entityType: "ticket",
      entityId: ticket._id,
      summary: `Replied on WhatsApp for ticket ${ticket.referenceId}`,
    });

    if (ticket.status === "open") {
      await applyStatus(ctx, ticket, "in_progress", staff.user, "", "first reply");
    }
    return { messageId };
  },
});

export const createManual = mutation({
  args: {
    customerType: customerTypeValidator,
    category: v.string(),
    description: v.string(),
    subject: v.optional(v.string()),
    priority: v.optional(priorityValidator),
    bookingReference: v.optional(v.string()),
    /** Used only to find an existing WhatsApp contact to reply to. */
    customerPhone: v.optional(v.string()),
  },
  returns: v.object({ ticketId: v.id("supportTickets"), referenceId: v.string() }),
  handler: async (
    ctx,
    args,
  ): Promise<{ ticketId: Id<"supportTickets">; referenceId: string }> => {
    const staff = await requirePermission(ctx, PERMISSIONS.TICKET_MANAGE);

    if (!TICKET_CATEGORIES.some((c) => c.id === args.category)) {
      return fail("VALIDATION", "Choose a ticket category.");
    }
    const description = clean(args.description, TICKET_DESCRIPTION_MAX + 1);
    if (description.length < TICKET_DESCRIPTION_MIN || description.length > TICKET_DESCRIPTION_MAX) {
      return fail(
        "VALIDATION",
        `The description must be ${TICKET_DESCRIPTION_MIN} to ${TICKET_DESCRIPTION_MAX} characters.`,
      );
    }

    // Staff typed the reference, so the booking is linked; but nobody has
    // proven the caller owns it, hence identityVerified stays false.
    let application: Doc<"applications"> | null = null;
    const reference = args.bookingReference?.trim().toUpperCase() || undefined;
    if (reference) {
      if (!BOOKING_REFERENCE.test(reference)) {
        return fail("VALIDATION", "A booking reference looks like VD-2026-00042.");
      }
      application = await ctx.db
        .query("applications")
        .withIndex("by_referenceId", (q) => q.eq("referenceId", reference))
        .first();
      if (!application || application.isDraft) {
        return fail("VALIDATION", "No booking was found with that reference.");
      }
    }

    // Link an existing WhatsApp conversation so staff can reply from the ticket.
    let contact: Doc<"whatsappContacts"> | null = null;
    let conversation: Doc<"conversations"> | null = null;
    const waId = normaliseWhatsAppNumber(args.customerPhone);
    if (waId) {
      contact = await ctx.db
        .query("whatsappContacts")
        .withIndex("by_waId", (q) => q.eq("waId", waId))
        .first();
      if (contact) {
        const contactId = contact._id;
        conversation = await ctx.db
          .query("conversations")
          .withIndex("by_whatsappContactId", (q) => q.eq("whatsappContactId", contactId))
          .order("desc")
          .first();
      }
    }

    const { ticketId, referenceId } = await createTicketCore(ctx, {
      customerType: args.customerType,
      category: args.category,
      description,
      subject: args.subject,
      priority: args.priority,
      bookingReference: reference,
      applicationId: application?._id,
      userId: application?.userId,
      partnerId: application?.partnerId,
      whatsappContactId: contact?._id,
      conversationId: conversation?._id,
      identityVerified: false,
      source: "admin",
      isDemo: contact?.isDemo,
      actor: staff.user,
      now: Date.now(),
    });
    return { ticketId, referenceId };
  },
});
