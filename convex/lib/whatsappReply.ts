import { ConvexError } from "convex/values";
import { z } from "zod";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { queueOutbound } from "./whatsappOutbound";
import { textMessage } from "../../lib/whatsapp/builders";
import { checkSendPolicy, readWhatsAppEnv } from "../../lib/whatsapp/policy";

/* ============================================================================
 * Staff -> customer WhatsApp reply, shared by `whatsappAdmin.sendReply` and
 * `supportTickets.replyViaWhatsApp` so the policy gates are identical:
 *   - the contact has not opted out (OPTED_OUT),
 *   - demo mode only reaches the allow-list (DEMO_RECIPIENT_BLOCKED),
 *   - free-form text only inside the 24-hour window (WINDOW_CLOSED).
 *
 * No permission is checked here: the caller has already done that.
 *
 * PRODUCTION REQUIREMENT: outside the 24-hour customer-service window Meta only
 * allows pre-approved message templates. None are wired for staff replies, so
 * such a reply is refused with WINDOW_CLOSED rather than sent. Approved
 * templates must be created in Meta Business Manager and wired in here before
 * go-live if staff need to start a conversation after 24 hours of silence.
 * ========================================================================== */

const replySchema = z.string().min(1).max(4096);

export function cleanReplyBody(body: string): string {
  return body.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

/** Why a reply to this contact would be refused right now, or null if it would go. */
export function replyBlock(
  contact: Doc<"whatsappContacts">,
  now: number = Date.now(),
): { code: string; message: string } | null {
  const decision = checkSendPolicy({
    waId: contact.waId,
    optedOut: contact.optedOut,
    lastInboundAt: contact.lastInboundAt,
    now,
    env: readWhatsAppEnv(process.env),
  });
  return decision.ok ? null : { code: decision.code, message: decision.message };
}

/** Validate, check policy and queue one staff reply. Returns the message row id. */
export async function sendStaffWhatsAppReply(
  ctx: MutationCtx,
  args: {
    staff: Doc<"users">;
    conversation: Doc<"conversations">;
    contact: Doc<"whatsappContacts">;
    body: string;
  },
): Promise<Id<"messages">> {
  const parsed = replySchema.safeParse(cleanReplyBody(args.body));
  if (!parsed.success) {
    throw new ConvexError({
      code: "VALIDATION",
      message: "A reply must be between 1 and 4096 characters.",
    });
  }

  // Refuse before anything is inserted so staff get the reason immediately.
  const blocked = replyBlock(args.contact);
  if (blocked) throw new ConvexError(blocked);

  const [messageId] = await queueOutbound(ctx, {
    conversationId: args.conversation._id,
    contactId: args.contact._id,
    messages: [{ payload: textMessage(parsed.data) }],
    authorRole: "staff",
    authorName: args.staff.fullName,
    authorUserId: args.staff._id,
  });
  return messageId;
}
