import type { StatusTone } from "./statuses";

/**
 * Support tickets: vocabularies shared by the WhatsApp bot, the Convex backend
 * and the admin UI. Pure data, no imports from Convex.
 *
 * Nothing here quotes fees, processing times or requirements (CLAUDE.md rule 5).
 */

export const TICKET_STATUSES = [
  "open",
  "in_progress",
  "waiting_for_customer",
  "resolved",
  "closed",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_CUSTOMER_TYPES = ["b2c", "b2b"] as const;
export type TicketCustomerType = (typeof TICKET_CUSTOMER_TYPES)[number];

export const TICKET_CUSTOMER_TYPE_LABELS: Record<TicketCustomerType, string> = {
  b2c: "B2C customer",
  b2b: "B2B partner",
};

export interface TicketStatusConfig {
  label: string;
  tone: StatusTone;
}

export const TICKET_STATUS_CONFIG: Record<TicketStatus, TicketStatusConfig> = {
  open: { label: "Open", tone: "info" },
  in_progress: { label: "In progress", tone: "progress" },
  waiting_for_customer: { label: "Waiting for customer", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
  closed: { label: "Closed", tone: "neutral" },
};

export const TICKET_PRIORITY_CONFIG: Record<TicketPriority, TicketStatusConfig> = {
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "info" },
  high: { label: "High", tone: "warning" },
  urgent: { label: "Urgent", tone: "danger" },
};

/** Statuses where the ticket still needs work. */
export const ACTIVE_TICKET_STATUSES: readonly TicketStatus[] = [
  "open",
  "in_progress",
  "waiting_for_customer",
];

/** Allowed moves. Reopening (resolved | closed -> open) is deliberate. */
export const TICKET_STATUS_TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  open: ["in_progress", "waiting_for_customer", "resolved", "closed"],
  in_progress: ["open", "waiting_for_customer", "resolved", "closed"],
  waiting_for_customer: ["open", "in_progress", "resolved", "closed"],
  resolved: ["open", "closed"],
  closed: ["open"],
};

/** Ticket categories offered by the bot. `id` is what is stored on bot state. */
export const TICKET_CATEGORIES = [
  { id: "booking", label: "Booking & appointment" },
  { id: "payment", label: "Payment" },
  { id: "documents", label: "Documents" },
  { id: "visa_status", label: "Visa status" },
  { id: "account", label: "Account / login" },
  { id: "other", label: "Other" },
] as const;

export type TicketCategoryId = (typeof TICKET_CATEGORIES)[number]["id"];

export function ticketCategoryLabel(id: string): string {
  return TICKET_CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

export const TICKET_DESCRIPTION_MIN = 10;
export const TICKET_DESCRIPTION_MAX = 1000;
