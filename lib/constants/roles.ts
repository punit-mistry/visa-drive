/**
 * Roles and permissions.
 *
 * This file is the single source of truth for authorisation and is imported by
 * BOTH the Next.js app (for hiding UI) and Convex functions (for enforcing
 * access). UI hiding is a convenience only — every protected Convex function
 * re-checks permission server-side. A role arriving from client state is never
 * trusted.
 */

export const USER_ROLES = [
  "customer",
  "partner",
  "support_agent",
  "visa_agent",
  "manager",
  "admin",
  "super_admin",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Roles that may access /admin at all. */
export const STAFF_ROLES = [
  "support_agent",
  "visa_agent",
  "manager",
  "admin",
  "super_admin",
] as const satisfies readonly UserRole[];

export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(role: string): role is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(role);
}

/**
 * B2B partners are neither staff nor ordinary customers.
 *
 * They reach `/partner`, book on behalf of their own clients, and are
 * authorised against the `partners` table — never against a staff profile.
 * `isStaffRole("partner")` is deliberately false, so every existing CRM guard
 * keeps refusing them without being touched.
 */
export function isPartnerRole(role: string): boolean {
  return role === "partner";
}

/** Ordering used for "at least this role" comparisons. */
export const ROLE_RANK: Record<UserRole, number> = {
  customer: 0,
  // Partners sit outside the staff ladder entirely, so they rank alongside
  // customers: every `roleAtLeast(role, "support_agent")` check in the CRM
  // keeps refusing them without being rewritten.
  partner: 0,
  support_agent: 10,
  visa_agent: 20,
  manager: 30,
  admin: 40,
  super_admin: 50,
};

export function roleAtLeast(role: UserRole, minimum: UserRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export const ROLE_LABELS: Record<UserRole, string> = {
  customer: "Customer",
  partner: "B2B Partner",
  support_agent: "Support Agent",
  visa_agent: "Visa Processing Agent",
  manager: "Manager",
  admin: "Admin",
  super_admin: "Super Admin",
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  customer: "Can book visas, upload documents and track their own applications.",
  partner:
    "Travel agent or agency. Books on behalf of their own customers at partner pricing.",
  support_agent: "Handles customer conversations and enquiries. Read-only on applications.",
  visa_agent: "Processes assigned applications, reviews documents and updates status.",
  manager: "Oversees all applications, assigns agents, manages the catalogue and reports.",
  admin: "Full operational access including payments, staff and settings.",
  super_admin: "Unrestricted, including destructive actions and role changes.",
};

/* -------------------------------------------------------------------------- */
/*                                 Permissions                                */
/* -------------------------------------------------------------------------- */

export const PERMISSIONS = {
  // Applications
  APPLICATION_VIEW_ALL: "application:view_all",
  APPLICATION_VIEW_ASSIGNED: "application:view_assigned",
  APPLICATION_UPDATE_STATUS: "application:update_status",
  APPLICATION_ASSIGN: "application:assign",
  APPLICATION_BULK_UPDATE: "application:bulk_update",
  APPLICATION_DELETE: "application:delete",
  APPLICATION_EXPORT: "application:export",
  APPLICATION_UPLOAD_FINAL: "application:upload_final_document",

  // Documents
  DOCUMENT_VIEW: "document:view",
  DOCUMENT_REVIEW: "document:review",
  DOCUMENT_REQUEST: "document:request",
  DOCUMENT_DOWNLOAD: "document:download",
  DOCUMENT_DELETE: "document:delete",

  // Customers
  CUSTOMER_VIEW: "customer:view",
  CUSTOMER_EDIT: "customer:edit",
  CUSTOMER_SUSPEND: "customer:suspend",
  CUSTOMER_EXPORT: "customer:export",

  // Enquiries / leads
  ENQUIRY_VIEW: "enquiry:view",
  ENQUIRY_MANAGE: "enquiry:manage",
  ENQUIRY_ASSIGN: "enquiry:assign",
  ENQUIRY_CONVERT: "enquiry:convert",

  // Catalogue (destinations + visa products)
  CATALOGUE_VIEW: "catalogue:view",
  CATALOGUE_EDIT: "catalogue:edit",
  CATALOGUE_PUBLISH: "catalogue:publish",
  CATALOGUE_DELETE: "catalogue:delete",

  // Payments
  PAYMENT_VIEW: "payment:view",
  PAYMENT_RECORD: "payment:record",
  PAYMENT_REFUND: "payment:refund",
  PAYMENT_EXPORT: "payment:export",

  // Conversations
  CONVERSATION_VIEW_ALL: "conversation:view_all",
  CONVERSATION_REPLY: "conversation:reply",
  CONVERSATION_ASSIGN: "conversation:assign",
  CONVERSATION_INTERNAL_NOTE: "conversation:internal_note",

  // B2B partners
  PARTNER_VIEW: "partner:view",
  PARTNER_MANAGE: "partner:manage",
  PARTNER_APPROVE: "partner:approve",
  PARTNER_PRICING: "partner:pricing",
  PARTNER_EXPORT: "partner:export",

  // Confirm / reschedule / cancel a visa appointment, and request payment for it
  APPOINTMENT_MANAGE: "appointment:manage",

  // External appointment-portal logins (decrypts the vault)
  CREDENTIAL_REVEAL: "credential:reveal",

  // WhatsApp bot inbox + settings
  WHATSAPP_VIEW: "whatsapp:view",
  WHATSAPP_MANAGE: "whatsapp:manage",

  // Support tickets (WhatsApp bot, phone, portal)
  TICKET_VIEW: "ticket:view",
  TICKET_MANAGE: "ticket:manage", // reply, change status/priority, internal notes
  TICKET_ASSIGN: "ticket:assign",

  // Staff & settings
  STAFF_VIEW: "staff:view",
  STAFF_MANAGE: "staff:manage",
  ROLE_ASSIGN: "staff:assign_role",
  SETTINGS_VIEW: "settings:view",
  SETTINGS_EDIT: "settings:edit",
  AUDIT_LOG_VIEW: "audit:view",
  ANALYTICS_VIEW: "analytics:view",

  // Dev / seed
  SEED_RUN: "seed:run",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;

const SUPPORT_AGENT_PERMISSIONS: Permission[] = [
  P.APPLICATION_VIEW_ALL,
  P.CUSTOMER_VIEW,
  P.ENQUIRY_VIEW,
  P.ENQUIRY_MANAGE,
  P.CONVERSATION_VIEW_ALL,
  P.CONVERSATION_REPLY,
  P.CONVERSATION_INTERNAL_NOTE,
  P.CATALOGUE_VIEW,
  P.DOCUMENT_VIEW,
  // Reading the partner directory is part of answering "who booked this?" on
  // the phone. Approving one, or changing what they pay, is not.
  P.PARTNER_VIEW,
  // Read the WhatsApp inbox. Replying uses conversation:reply.
  P.WHATSAPP_VIEW,
  // Work the support-ticket queue. Assigning tickets is a manager action.
  P.TICKET_VIEW,
  P.TICKET_MANAGE,
];

const VISA_AGENT_PERMISSIONS: Permission[] = [
  ...SUPPORT_AGENT_PERMISSIONS,
  P.APPLICATION_VIEW_ASSIGNED,
  P.APPLICATION_UPDATE_STATUS,
  P.APPOINTMENT_MANAGE,
  P.APPLICATION_UPLOAD_FINAL,
  P.DOCUMENT_REVIEW,
  P.DOCUMENT_REQUEST,
  P.DOCUMENT_DOWNLOAD,
  P.PAYMENT_VIEW,
  P.ANALYTICS_VIEW,
];

const MANAGER_PERMISSIONS: Permission[] = [
  ...VISA_AGENT_PERMISSIONS,
  P.APPLICATION_ASSIGN,
  P.APPLICATION_BULK_UPDATE,
  P.APPLICATION_EXPORT,
  P.CUSTOMER_EDIT,
  P.CUSTOMER_EXPORT,
  P.ENQUIRY_ASSIGN,
  P.ENQUIRY_CONVERT,
  P.CATALOGUE_EDIT,
  P.CATALOGUE_PUBLISH,
  P.CONVERSATION_ASSIGN,
  P.TICKET_ASSIGN,
  P.PAYMENT_RECORD,
  P.PAYMENT_EXPORT,
  P.PARTNER_MANAGE,
  P.PARTNER_EXPORT,
  // Read and update a customer's appointment-portal login. Every reveal is audited.
  P.CREDENTIAL_REVEAL,
  // Bot kill switch, demo reset.
  P.WHATSAPP_MANAGE,
  P.STAFF_VIEW,
  P.SETTINGS_VIEW,
];

const ADMIN_PERMISSIONS: Permission[] = [
  ...MANAGER_PERMISSIONS,
  P.APPLICATION_DELETE,
  P.CUSTOMER_SUSPEND,
  P.CATALOGUE_DELETE,
  P.DOCUMENT_DELETE,
  P.PAYMENT_REFUND,
  // Approving a partner grants them a login and a price list, so it sits with
  // the roles that already manage money and permissions.
  P.PARTNER_APPROVE,
  P.PARTNER_PRICING,
  P.STAFF_MANAGE,
  P.SETTINGS_EDIT,
  P.AUDIT_LOG_VIEW,
  P.SEED_RUN,
];

const SUPER_ADMIN_PERMISSIONS: Permission[] = [
  ...ADMIN_PERMISSIONS,
  P.ROLE_ASSIGN,
];

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  customer: [],
  // A partner holds no CRM permission at all. Everything they may do is
  // decided by `convex/lib/partners.ts` against their own `partners` row —
  // which is also what scopes them to their own data.
  partner: [],
  support_agent: dedupe(SUPPORT_AGENT_PERMISSIONS),
  visa_agent: dedupe(VISA_AGENT_PERMISSIONS),
  manager: dedupe(MANAGER_PERMISSIONS),
  admin: dedupe(ADMIN_PERMISSIONS),
  super_admin: dedupe(SUPER_ADMIN_PERMISSIONS),
};

function dedupe<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

/**
 * Resolve the effective permission set for a user.
 * `extra` / `revoked` come from their staffProfile and allow per-person
 * tuning without inventing new roles.
 */
export function resolvePermissions(
  role: UserRole,
  extra: readonly string[] = [],
  revoked: readonly string[] = [],
): Set<string> {
  const set = new Set<string>(ROLE_PERMISSIONS[role] ?? []);
  for (const p of extra) set.add(p);
  for (const p of revoked) set.delete(p);
  return set;
}

export function hasPermission(
  role: UserRole,
  permission: Permission,
  extra: readonly string[] = [],
  revoked: readonly string[] = [],
): boolean {
  return resolvePermissions(role, extra, revoked).has(permission);
}

/**
 * Roles a given role is allowed to grant. Prevents privilege escalation.
 *
 * `partner` is deliberately absent from every list, including a super admin's.
 * Becoming a partner means having an approved row in the `partners` table, so
 * the role is granted by `partners.setStatus` and revoked by the same call —
 * `users.setRole` cannot be used to mint a partner with no partner record, and
 * (because the target's own role must also be assignable) cannot be used to
 * strip one out from under their account either.
 */
export function assignableRoles(actor: UserRole): UserRole[] {
  if (actor === "super_admin") {
    return USER_ROLES.filter((role) => role !== "partner");
  }
  if (actor === "admin") {
    return ["customer", "support_agent", "visa_agent", "manager"];
  }
  return [];
}
