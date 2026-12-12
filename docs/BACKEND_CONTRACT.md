# VisaDrive — Convex backend contract

This file is the agreed surface between the Convex backend and the three
front-end surfaces (marketing, customer portal, admin CRM). **Function names
and argument shapes here are binding** — the UI is written against them.

If you need a function that is not listed, add it *and append it here* in the
same change.

## Ground rules

1. Every function declares `args` with `v.*` validators and a `returns`
   validator where practical.
2. `query` / `mutation` / `action` = public (still auth-checked inside).
   `internalQuery` / `internalMutation` / `internalAction` = callable only
   from other Convex functions or the scheduler.
3. Protected functions begin with a helper from `convex/lib/auth.ts`:
   `requireUser`, `requireStaff`, `requirePermission`, `requireRole`,
   `requireApplicationAccess`, `requireBookingEditor`, `requireDocumentAccess`,
   `requireConversationAccess`, `requirePartner`. **Never** read a role — or a
   partner id — from an argument.
4. Money is an integer in the smallest currency unit (paise).
5. Admin actions that change status, money, permissions or customer-visible
   data call `recordAudit` from `convex/lib/audit.ts`.
6. Notifications are never created inline. Call:
   `ctx.scheduler.runAfter(0, internal.notifications.dispatch, { ... })`.
7. Paginated list queries use Convex `paginationOpts` and return
   `{ page, isDone, continueCursor }`.

---

## `convex/users.ts`

| Export | Kind | Purpose |
| --- | --- | --- |
| `current` | query | Current user row + resolved permissions, or `null`. |
| `getById` | query | Staff-only lookup of one user. |
| `listCustomers` | query | Paginated, filter `{ search?, status?, sort? }`. Requires `customer:view`. Each row also carries `partnerLinks[]` (`partnerCustomers.by_userId`, max 10; `partnerId`/`partnerName`/`reference` are `null` unless the caller holds `partner:view`) — empty means B2C, non-empty means B2B. The admin Type filter runs client-side over loaded pages. |
| `customerProfile` | query | One customer + applications, payments, conversations summary. Also returns `partnerLinks`, `bookings` (up to 50 applications), `documentCount` (documents `by_userId`, capped 500). `partnerMargin` is stripped from `bookings` / `recentApplications` unless the caller holds `partner:pricing`. |
| `updateProfile` | mutation | Caller edits their own name/phone/opt-ins. |
| `markTourSeen` | mutation | Self-only. Records a dismissed guided tour on `users.dismissedTours`; capped at 20 ids. Unaudited — a UI preference, not a consequential change. |
| `resetTour` | mutation | Self-only. Removes one tour id so the walkthrough can be replayed. |
| `updateCustomer` | mutation | Requires `customer:edit`. Name, phone and opt-ins only; re-snapshots the name/phone onto the customer's recent applications. Refuses staff targets. |
| `setRole` | mutation | Requires `staff:assign_role`; blocks escalation above the actor. |
| `suspendCustomer` / `reactivateCustomer` | mutation | Requires `customer:suspend`. Audited. |
| `upsertFromClerk` | internalMutation | Called by the Clerk webhook. Returns the user id, or `null` when the address already belongs to another row and this identity has not verified it. |
| `syncFromClerk` | mutation | Self-heal when the webhook lags. Builds the row from the verified JWT only; `{ status: "ready" \| "incomplete" \| "deleted" }`. |
| `deleteFromClerk` | internalMutation | Soft-delete on Clerk user deletion. |
| `listStaff` | query | Requires `staff:view`. |
| `inviteStaff` | mutation | Requires `staff:manage`. Creates or promotes a user + staffProfile. Re-inviting an existing account is a role change, so it carries the same rank and last-super-admin guards as `setRole`. |
| `updateStaffProfile` | mutation | Requires `staff:manage`. Only a super admin may edit a super admin's profile; `extraPermissions` must be known permissions the actor already holds; cannot deactivate the last super admin. |
| `linkClerkAccount` | mutation | Requires `staff:manage`. Attaches a provisioned sign-in to an invited row; only ever rewrites a `pending:` placeholder, onto a Clerk id nobody else holds. |
| `deactivateStaff` | mutation | Requires `staff:manage`. |

## `convex/destinations.ts`

| Export | Kind | Purpose |
| --- | --- | --- |
| `listPublished` | query | Public. Ordered by `displayOrder`. Includes `startingPrice` + `productCount`. |
| `getBySlug` | query | Public. Returns destination + published products + FAQs, or `null`. |
| `listAll` | query | Admin. Requires `catalogue:view`. |
| `create` / `update` | mutation | Requires `catalogue:edit`. Audited. |
| `setPublished` | mutation | Requires `catalogue:publish`. Audited. |
| `remove` | mutation | Requires `catalogue:delete`. Refuses if products exist. |
| `reorder` | mutation | Requires `catalogue:edit`. |

## `convex/visaProducts.ts`

| Export | Kind | Purpose |
| --- | --- | --- |
| `listByDestinationSlug` | query | Public, published only. |
| `getBySlug` | query | Public. `{ destinationSlug, slug }` → product + requirements + FAQs. |
| `listAll` | query | Admin, filters `{ destinationId?, category?, isPublished? }`. |
| `create` / `update` | mutation | Requires `catalogue:edit`. Audited. |
| `setPublished` | mutation | Requires `catalogue:publish`. Audited. |
| `remove` | mutation | Requires `catalogue:delete`. |
| `duplicate` | mutation | Requires `catalogue:edit`. |
| `searchForDiscovery` | query | Public. Powers the homepage discovery form: `{ fromCountry?, toCountry?, purpose? }`. |

## `convex/visaRequirements.ts`

`listByProduct` (public query), `create`, `update`, `remove`, `reorder`
(mutations, `catalogue:edit`).

## `convex/visaFAQs.ts`

`listPublic` (query, `{ scope, destinationId?, visaProductId? }`), `listAll`,
`create`, `update`, `remove`, `reorder`.

## `convex/applications.ts`

| Export | Kind | Purpose |
| --- | --- | --- |
| `createDraft` | mutation | `{ visaProductId, travellerCount }` → `{ applicationId, referenceId }`. Seeds the signed-in user as the primary applicant. Reuses only the caller's own direct draft for the product — never a partner (B2B) draft. |
| `saveDraftStep` | mutation | Autosave. `{ applicationId, step, patch }`. Owner, or the placing partner on a B2B draft; the owning traveller of a partner draft gets `FORBIDDEN` ("Your travel agent manages this booking.") unless they hold `application:update_status`. |
| `getDraft` | query | Owner, or the partner who placed a B2B booking. Full wizard state: application + applicants + documents + product + requirements + destination. `application.partnerMargin` is present only for the partner. |
| `listMyDrafts` | query | Owner only. Never includes `partnerMargin`. Excludes partner-placed drafts (`partnerId` set) — the agent edits those. `getDraft` is `FORBIDDEN` ("Your travel agent manages this booking.") for the owning traveller of a partner booking; the placing partner (even when their own account is the owner) and staff with `application:update_status` still pass. |
| `submit` | mutation | A draft with `partnerId` set can only be submitted by its partner; anyone else (including the owning traveller) gets `FORBIDDEN` (checked straight after the idempotent already-submitted return). For direct bookings, missing mandatory documents no longer block: the booking lands in `documents_pending` (else `submitted`) and the `BOOKING_SUBMITTED` notification names the pending next step. Validates completeness (a NEW booking needs >= 1 preferred appointment date — problem "Choose at least one preferred appointment date"), refuses a no-longer-published product (`PRODUCT_UNAVAILABLE`), freezes `pricing`, sets `appointment.status = "awaiting_confirmation"`, writes `statusHistory`, notifies. Returns `{ ..., requiresPayment: false, awaitingAppointment: true, total }` — payment is requested after staff confirm the appointment (`requiresPayment` kept only for compatibility). **Partner bookings** (`viaPartner`) differ: if the application has no applicants they are created first from the customer's saved partner-scoped `travelers` (up to `travellerCount`, first is primary) via `applyTravelerToApplication`, else one minimal applicant from the `partnerCustomers.fullName` (single-name customers get lastName "-"); `travellerCount` is then set to the number created. The gate requires only >= 1 applicant with first+last name, terms, >= 1 preferred date and appointment-portal credentials (`portalCredentialId`, or a `partnerCustomer`-scoped `appointmentCredentials` row, which is linked) — problem "Add the appointment portal login". `requiredApplicantFields` and mandatory documents are NOT required at submit (collected afterwards). B2C behaviour is unchanged. |
| `listMine` | query | Paginated. Owner only. Never includes `partnerMargin`. Rows carry `appointment: { status, confirmedDate, preferredCount, version } \| null` (never the full object / `staffNote`) and `paymentAvailable`. |
| `getMine` | query | Owner only. Application + applicants + documents + timeline + payments + `paymentAvailable` (appointment confirmed — or legacy row with no `appointment` — AND unpaid/pending/partially_paid/failed AND online mode AND total > 0). `partnerMargin` is stripped for the owner (the end traveller on a B2B booking); kept only for the placing partner or staff. `application.appointment.staffNote` is stripped for every non-staff caller (also in `getDraft`, `listMyDrafts`, `getByReference`, `partnerBookings.getMine`). |
| `getByReference` | query | Owner-or-staff. For the confirmation page. Same `partnerMargin` rule as `getMine`. |
| `cancelMine` | mutation | Owner only, and only while pre-processing. |
| `listForAdmin` | query | Paginated + filters `{ search?, status?, paymentStatus?, destinationId?, assignedAgentId?, partnerId?, dateFrom?, dateTo?, sort? }`. `partnerId` (uses `by_partner_createdAt`) additionally requires `partner:view`; `exportCsv` accepts it too as a narrowing filter. Each row also carries `assignedAgentName` and `partnerName` (agency name for B2B bookings, else `null`). `partnerMargin` is always stripped from rows (the list never renders it). |
| `getForAdmin` | query | Full workspace payload, plus for B2B bookings: `partner: { _id, partnerCode, agencyName, contactPersonName, contactEmail, contactPhone, businessType, city, country, status, bookingCount } \| null`, `partnerCustomer: { _id, fullName, email, phone?, reference? } \| null` (the partner's `partnerCustomers` row for the booking's customer), `commercials: { partnerMargin: <frozen snapshot> \| null } \| null`. `partner` is `null` unless the caller holds `partner:view`. `commercials` is `null` and `application.partnerMargin` is removed unless the caller holds `partner:pricing`; `partnerMargin: null` means not frozen yet. |
| `updateStatus` | mutation | Validates against `ALLOWED_TRANSITIONS`. Audited + notifies. A booking in `draft` can only be moved by staff to `cancelled` (also closes the draft, `isDraft = false`); any other move is `INVALID_TRANSITION` ("Drafts are submitted by the customer"), even with `force`, and `getForAdmin.allowedTransitions` is `["cancelled"]` for drafts. `draft -> documents_pending` was removed from `ALLOWED_TRANSITIONS`. Shared helper `applyStatusChange` now lives in `convex/lib/statusChange.ts`. |
| `bulkUpdateStatus` | mutation | Requires `application:bulk_update`. Draft rows are skipped ("Drafts are submitted by the customer") unless the target is `cancelled`, matching `updateStatus`. |
| `updateMyTripDetails` | mutation | Owner only (not partner, not staff). `{ applicationId, patch: { travelPurpose?, intendedArrivalDate?, intendedDepartureDate? } }`. Only on direct bookings (`partnerId` unset — agents manage B2B bookings; `FORBIDDEN`) in status `submitted` or `documents_pending` and not appointment-locked (`isBookingLocked`); otherwise `NOT_EDITABLE`. Audited. |
| `updateTripDetails` | mutation | Requires `application:update_status`. Staff correcting travel dates, purpose, departure country and contact phone after submission. Cannot reach status, pricing or travellerCount. Audited. |
| `assignAgent` | mutation | Requires `application:assign`. |
| `uploadFinalDocument` | mutation | Requires `application:upload_final_document`. |
| `markCompleted` | mutation | Requires `application:update_status`. |
| `exportCsv` | action | Requires `application:export`. Returns a CSV string. |

## `convex/partners.ts`

B2B partner accounts. Approval (`setStatus` → `approved`) is the **only** thing
that grants the `partner` role, and anything else takes it back;
`users.setRole` deliberately cannot reach the role at all
(`assignableRoles` excludes it).

| Export | Kind | Purpose |
| --- | --- | --- |
| `register` | mutation | Signed-in caller applies to become a partner. Re-submitting while pending/rejected updates the same row rather than creating a second. Notifies staff holding `partner:approve`. |
| `myProfile` | query | The caller's own partner row via `publicPartnerView` (no internal note, no reviewer), or `null`. Never throws — the "not a partner yet" screen needs it. |
| `updateMyProfile` | mutation | Partner edits their own business details. Changing name or type on an approved account returns it to `under_review`. GST / PAN / website are no longer collected on the self-service form (still optional server-side); a save never blanks stored values (`normaliseBusiness` omits unsupplied keys). |
| `listForAdmin` | query | Paginated + filters `{ search?, status?, businessType?, sort? }`. Requires `partner:view`. |
| `overview` | query | KPI strip, top partners, pending approvals, recent activity. Requires `partner:view`. |
| `getForAdmin` | query | Partner + login + documents + allowed transitions. Requires `partner:view`. |
| `bookingsForAdmin` / `customersForAdmin` | query | Paginated, scoped to one partner. Requires `partner:view`. |
| `activityForAdmin` | query | The partner's timeline, read from `auditLogs` by entity. |
| `createByAdmin` | mutation | Requires `partner:manage` (plus `partner:approve` for `approveNow`). Reuses an existing login by email; refuses a staff address. |
| `updateByAdmin` / `setInternalNote` | mutation | Requires `partner:manage`. |
| `setDefaultMarkup` | mutation | Requires `partner:pricing`. Audited + notifies the partner. |
| `setStatus` | mutation | Requires `partner:approve`. Validates against `PARTNER_TRANSITIONS`; reject/suspend demand a reason. Grants or revokes the role. Audited + notifies. |
| `remove` | mutation | Requires `partner:manage`. Soft delete — bookings and audit trail survive. |
| `recount` | mutation | Rebuilds the denormalised counters. |
| `exportCsv` | action | Requires `partner:export`. |
| `myDashboard` | query | The partner's own KPIs and trend. Scoped by `requirePartner`. Excludes drafts and cancelled bookings from totals/volume/margin (matches `recountPartner`). KPIs: `totalCustomers`, `totalBookings`, `pendingApplications`, `appointmentsAwaiting`, `appointmentsConfirmed`, `paymentsPending`, `completedApplications`. Also returns `recentCustomers` and `actionNeeded` (awaiting documents / payment open). |
| `myQuote` | query | Server-computed price for one product at one traveller count. |

## `convex/partnerPricing.ts`

One rule per (partner, visa product); the row stores the *recipe*
(`markup_percent` / `markup_amount` / `fixed_price`), never a resolved total,
so a catalogue change flows through without a backfill.

| Export | Kind | Purpose |
| --- | --- | --- |
| `listForPartner` | query | The margin table. Requires `partner:view`. |
| `setRule` | mutation | Requires `partner:pricing`. Refuses a fixed price below the government fee. Audited + notifies. |
| `clearRule` | mutation | Requires `partner:pricing`. Deactivates rather than deletes. |
| `bulkSetForDestination` | mutation | Requires `partner:pricing`. Markup modes only. |
| `myCatalogue` | query | The partner's own read-only price list. Partner id comes from the session. |
| `myProduct` | query | One product + requirements + the partner's quote, for the booking wizard. |

## `convex/partnerBookings.ts`

**No function here takes a partner id as an argument** — every one resolves it
from the session with `requirePartner`, which is what makes cross-partner
access impossible rather than merely checked.

| Export | Kind | Purpose |
| --- | --- | --- |
| `upsertCustomer` | mutation | Add or edit a customer on the caller's own book. Links an existing `users` row by email; refuses a staff address. |
| `listMyCustomers` / `myCustomer` | query | The caller's customer book and one customer's booking history. |
| `archiveCustomer` | mutation | Archive / restore. |
| `createDraft` | mutation | Starts a booking. `pricing` and `partnerMargin` are computed by `resolvePartnerQuote`; the traveller owns the application, the partner is stamped on it. Idempotent per (product, customer). |
| `listMine` / `getMine` / `listMyDrafts` | query | Scoped reads. `getMine` strips the internal timeline and the assigned agent, and adds the margin. |
| `discardDraft` | mutation | Cancels an unsubmitted draft. |
| `updateCustomerProfile` | mutation | `{ partnerCustomerId, fullName, email, phone?, reference?, notes? }`. Edits the partner's customer row; the linked `users` row is only touched when it is a `pending:` placeholder used by no other customer row — a real account's email is never rewritten. Audited (`partner.customer_updated`, field names only). |
| `listCustomerTravellers` | query | `{ partnerCustomerId }`. Saved traveller profiles (`travelers` rows with `partnerId` + `partnerCustomerId`). |
| `upsertCustomerTraveller` | mutation | `{ partnerCustomerId, travelerId?, label?, firstName, lastName, dateOfBirth?, gender?, nationality?, maritalStatus?, occupation?, email?, phone?, address?, passport*… }`. Validated like the applicant form; max 50 per customer. Audited (`partner.traveller_saved`, field names only, never passport values). |
| `removeCustomerTraveller` | mutation | `{ partnerCustomerId, travelerId }`. Audited (`partner.traveller_removed`). |
| `applySavedTravellers` | mutation | `{ applicationId, travelerIds[] }`. Creates/refreshes applicants from saved profiles via the shared `convex/lib/travellers.ts` helper. `BOOKING_LOCKED` / `APPLICATION_LOCKED` when the booking is no longer editable; 20-traveller cap. On a submitted booking (`!isDraft`) only profiles already on it may be refreshed; any other is `NOT_EDITABLE` ("contact VisaDrive") because pricing is frozen. `upsertCustomer` refuses staff- and partner-role emails (`VALIDATION`). |
| `saveApplicantToCustomerProfile` | mutation | `{ applicationId, applicantId }`. Saves/refreshes the customer's saved profile from a booking traveller (matched by link, else passport number). |
| `listCustomerDocuments` | query | `{ partnerCustomerId }`. Document metadata across the customer's bookings (no URLs; open via `documents.getSignedUrl`). |

`myCustomer` bookings now also carry `appointment` (summary) and `paymentAvailable`.
Partner-saved `travelers` rows are invisible to the customer's own
`travelers.*` functions.

Submission goes through the existing `applications.submit` — there is no second
booking system. `requireBookingEditor` in `convex/lib/auth.ts` is what lets the
partner reach the wizard mutations (`getDraft`, `saveDraftStep`, `submit`,
`cancelMine`) on an application the traveller owns.

## `convex/appointments.ts`

Appointment-first booking: preferences at submit, staff confirm a date, payment
follows. Confirm / reschedule / cancel never change `application.status`; each
writes a customer-visible `statusHistory` note, an audit row and notifications
(dedupe keys include `appointment.version`). Helpers in `convex/lib/appointments.ts`;
date rules in `lib/helpers/appointment-dates.ts` (IST-midnight epoch ms; strictly after today,
<= 2 years ahead, preferred 1-15, unavailable 0-60, no overlap -> `DATE_CONFLICT`).

| Export | Kind | Purpose |
| --- | --- | --- |
| `setAppointmentPreferences` | mutation | Applicant side (`requireBookingEditor`: owner or placing partner; the owning traveller of a partner-placed booking gets `FORBIDDEN` unless staff with `application:update_status`). `{ applicationId, preferredDates, unavailableDates, hasPreviousVisaRejection?, previousVisaRejectionNote? }`. Rejection "yes" needs a note >= 5 chars (`REJECTION_NOTE_REQUIRED`). Allowed while draft and, after submit, until the appointment is confirmed or payment is paid/partially_paid; then `APPOINTMENT_LOCKED`. Creates `appointment` (`version: 0`) on first write; preserves `version`. |
| `updateAppointmentPreferencesAsStaff` | mutation | `appointment:manage`. Same args; allowed even when locked. Audited. |
| `confirmAppointment` | mutation | `appointment:manage`. `{ applicationId, date, note? }` (`note` is INTERNAL -> `staffNote`). Submitted, open application only; date may be outside the preferred list but not unavailable (`DATE_UNAVAILABLE`); `ALREADY_CONFIRMED` if already confirmed. Notifies traveller + partner, then sends the payment request. Audits `appointment.confirmed` (+ `payment.request_sent`). Returns `{ version, confirmedDate, paymentRequested }`. |
| `rescheduleAppointment` | mutation | `appointment:manage`. `{ applicationId, date, reason }`. Confirmed only; new date must differ; reason required; allowed after payment. Audits `appointment.rescheduled`. |
| `cancelAppointment` | mutation | `appointment:manage`. `{ applicationId, reason }`. Does not cancel the application or refund. Audits `appointment.cancelled`. |
| `setAppointmentStaffNote` | mutation | `appointment:manage`. `{ applicationId, note }`. Internal only. Audited. |

New notification types: `appointment.confirmed|rescheduled|cancelled`,
`partner.appointment_confirmed|rescheduled|cancelled`, `partner.payment_requested`.
Dedupe keys: `appt:{id}:confirmed|rescheduled|cancelled:{version}` (partner copies prefixed `partner:`),
`payment:{id}:requested:{version}` (confirmation) / `payment:{id}:requested:resend:{hourBucket}` (re-send).

## `convex/appointmentCredentials.ts`

Logins for the *external* visa-appointment portal (not VisaDrive logins). AES-256-GCM
(`v1:<iv>:<data>`), key from the Convex env var `CREDENTIALS_ENCRYPTION_KEY`; missing or
invalid key throws `CREDENTIALS_NOT_CONFIGURED` (never plaintext). Encryption and decryption
happen in actions only. Target is `{ kind: "self" } | { kind: "partnerCustomer", partnerCustomerId } |
{ kind: "application", applicationId }`; access is resolved by `requireCredentialAccess` in
`convex/lib/auth.ts`: a B2C customer reaches their own user-scoped record, a partner reaches
only the partnerCustomer-scoped records of their own customers, staff need `credential:reveal`
(or are the assigned agent holding `application:update_status`, read/reveal only).

| Export | Kind | Purpose |
| --- | --- | --- |
| `getSummary` | query | `{ target }` -> `{ exists, loginIdHint, questions: string[], updatedAt }`. Never ciphertext or answers. |
| `save` | action | `{ target, loginId, password, securityQuestions: [{ question, answer }] x3 }`. Validates, encrypts each secret, upserts, links `applications.portalCredentialId`. Audits `credential.updated`. |
| `reveal` | action | `{ target }` -> `{ loginId, password, securityQuestions: [{ question, answer }] }`. Audits `credential.revealed` on every call. |
| `authorise` | internalQuery | Early access check for `save` / `reveal`. |
| `store` | internalMutation | Re-verifies access, writes ciphertext, audits. |
| `fetchForReveal` | internalMutation | Re-verifies access, audits the reveal, returns ciphertext to `reveal`. |

## `convex/partnerDocuments.ts`

`generateUploadUrl`, `attach`, `listMine`, `listForAdmin` (`partner:view`),
`review` (`partner:approve`, rejection needs a note), `remove`. Also exports
`requirePartnerDocumentAccess`, used by `documents.getPartnerSignedUrl`.

## `convex/applicants.ts`

`listByApplication`, `upsert`, `remove`, `reorder`. Owner-or-staff, ownership
verified through the parent application. On a B2B booking the owning traveller
cannot `upsert`/`remove`/`reorder` (`FORBIDDEN`, only the placing partner or staff with
`application:update_status`). Once the application is no longer a draft, the owner and
partner cannot add a NEW applicant or `remove` one (`NOT_EDITABLE` — price is frozen);
editing an existing applicant and `reorder` still work. Staff with the grant may, and
that is audited (`application.traveller_added` / `application.traveller_removed`, pricing unchanged). Non-staff edits are refused with
`BOOKING_LOCKED` once the appointment is confirmed or payment is paid/partially_paid
(document uploads stay open).

## `convex/travelers.ts`

`listMine`, `upsert`, `remove`, `applyToApplication`. Owner only (`applyToApplication` is `FORBIDDEN` on a partner-placed booking, and `NOT_EDITABLE` when it would add a new traveller after submit; filling an existing `applicantId` still works). Rows saved by a partner (`partnerId` set) are skipped by every function here. `travelers` gained optional `maritalStatus`, `occupation`, `passportIssuingAuthority`, `partnerId`, `partnerCustomerId` and index `by_partnerCustomer`.

## `convex/documents.ts`

| Export | Kind | Purpose |
| --- | --- | --- |
| `generateUploadUrl` | mutation | Owner-or-staff-or-partner. Checks the application is still editable. |
| `attach` | mutation | Records a document after upload. Supersedes any previous version. Bumps `updatedAt` unless staff uploaded. When the customer's own upload (not staff, not a partner) leaves no mandatory document missing AND no open `documentRequests` on a `documents_pending` booking, the status advances to `documents_submitted` via `applyStatusChange` (history, audit, customer `APPLICATION_STATUS_CHANGED` + partner copy) and staff are notified (assigned agent, or `notifiableStaff` if unassigned) with a per-cycle dedupe key. |
| `listByApplication` | query | Owner-or-staff. Returns the checklist merged with uploads. |
| `getSignedUrl` | query | Mints a traveller file's URL after `requireDocumentAccess`. |
| `getPartnerSignedUrl` | query | Mints a partner's business-document URL after `requirePartnerDocumentAccess`. |

**These two exports are the only places in the codebase that call
`ctx.storage.getUrl`.** Both live in this module so "where can a file URL come
from?" has a one-file answer.
| `review` | mutation | Requires `document:review`. `{ documentId, status, note? }`. Audited + notifies. |
| `remove` | mutation | Owner (before submit) or `document:delete`. |
| `listForAdmin` | query | Paginated, filter `{ status?, applicationId?, reviewerId? }`. |

## `convex/documentRequests.ts`

`create` (`document:request`), `listByApplication`, `cancel`, `fulfil`
(internal, called by `documents.attach`).

## `convex/payments.ts`

| Export | Kind | Purpose |
| --- | --- | --- |
| `createRazorpayOrder` | action | Owner, or the partner who placed the booking (staff are refused). Takes no amount: charges the `pricing.total` frozen at submit (no re-pricing at checkout). A booking with an `appointment` must have it confirmed (`APPOINTMENT_NOT_CONFIRMED`); a LEGACY booking with no `appointment` field stays payable as before. Failed attempts start a fresh order. |
| `sendPaymentRequest` | mutation | `appointment:manage`. `{ applicationId }` -> `{ sent }`. Re-sends `payment.requested` (link `/checkout/{id}`; Razorpay hosted Payment Links are not implemented); deduped per hour. `PAYMENT_NOT_AVAILABLE` when nothing is owed online. |
| `verifyRazorpayPayment` | action | Verifies HMAC signature. Idempotent via `providerEventId`. |
| `handleWebhookEvent` | internalAction | Called from `http.ts`. The authoritative paid signal. |
| `markPaidInternal` | internalMutation | Single place that flips an application to `paid`. |
| `recordManualPayment` | mutation | Requires `payment:record`. Audited. |
| `recordRefund` | mutation | Requires `payment:refund`. Audited. |
| `listMine` | query | Owner only. |
| `listForAdmin` | query | Paginated + filters. Requires `payment:view`. |
| `financeSummary` | query | Totals for the finance dashboard. |
| `exportCsv` | action | Requires `payment:export`. |

## `convex/enquiries.ts`

`submit` (**public mutation, no auth** — rate-limited, returns a reference;
`source` accepts `help_assistant` for questions handed over from the in-app
help panel),
`listForAdmin`, `getForAdmin`, `updateLeadStatus`, `assign`,
`setFollowUp`, `recordContactAttempt`, `convertToApplication`, `exportCsv`.

## `convex/conversations.ts`

`createForApplication`, `listMine`, `getMine`, `listForAdmin`, `getForAdmin`,
`updateStatus`, `assign`, `markRead`.

## `convex/messages.ts`

`listByConversation` (strips `isInternal` rows for customers), `send`,
`sendInternalNote`, `markRead`.

## `convex/notifications.ts`

| Export | Kind | Purpose |
| --- | --- | --- |
| `dispatch` | internalMutation | **The single entry point.** Dedupes on `dedupeKey`, writes the in-app row, schedules email/WhatsApp. |
| `listMine` / `unreadCount` | query | Owner only. |
| `markRead` / `markAllRead` | mutation | Owner only. |
| `sendEmail` | internalAction | Resend. No-ops with a log line when `RESEND_API_KEY` is unset. |
| `sendWhatsApp` | internalAction | WhatsApp Cloud API. No-ops when unset. |

`dispatch` args:
```ts
{
  userId: Id<"users">,
  type: string,              // see lib/constants/notifications.ts
  title: string,
  body: string,
  link?: string,
  dedupeKey: string,         // e.g. `app:${applicationId}:status:${status}`
  channels?: ("in_app" | "email" | "whatsapp")[],
  applicationId?, conversationId?, enquiryId?,
  emailTemplate?: string,
  emailData?: any,
}
```

## `convex/analytics.ts`

All require `analytics:view`. Every figure is computed from real rows — no
hardcoded numbers anywhere.

`overviewKpis`, `applicationsOverTime`, `revenueOverTime`,
`destinationBreakdown`, `categoryBreakdown`, `statusDistribution`,
`recentBookings`, `recentEnquiries`, `pendingTasks`, `followUpReminders`,
`conversionFunnel`.

## `convex/appSettings.ts`

`getPublic` (public query), `getAll` (`settings:view`), `set`
(`settings:edit`, audited), `setMany`.

## `convex/auditLogs.ts`

`listForAdmin` (paginated, `audit:view`), `listForEntity`.

## `convex/internalNotes.ts`

`listForEntity`, `add`, `remove`, `togglePin`. Staff only.

## `convex/admin.ts`

`dashboardSummary` (one call powering the admin home), `globalSearch`
(applications + customers + enquiries), `pendingWorkQueue`.

## `convex/seed.ts`

`run` (mutation, requires `seed:run` **or** an empty database on a local
deployment), `reset`, `status`. Seeds the six destinations, their visa
products, requirements, FAQs, plus demo customers/applications/payments/
conversations — all flagged `isDemoContent: true`.

## `convex/whatsapp.ts` (internal only)

`ingestWebhook` (dedupes each batch item on `whatsappWebhookEvents.by_dedupeKey`,
schedules the two below), `processMessage` (contact + conversation + inbound
row + STOP/START, always; schedules `runBot` when the bot may answer),
`runBot` (action; wraps `applyBotStep`, marks the event failed on error),
`applyBotStep` (bot step + effects + replies + event "done" in one transaction,
so a retry cannot reply twice), `markBotFailed`, `processStatus` (monotonic
delivery receipts; a receipt for an unknown wamid is re-checked once after 30s),
`sweepStuckEvents` (cron every 10 min, see `convex/crons.ts`: inbound events
still "pending" after 10 minutes, looking back one day, are marked failed and the
conversation is escalated to staff once: high priority, handoff flag, one
notification with dedupe key `wa:botfail:<eventId>`). `markBotFailed` escalates the
same way. `WHATSAPP_DEMO_MODE=true` suppresses all WhatsApp notifications to
non-allow-listed numbers app-wide, so it must never be on in production.

## `convex/whatsappSend.ts` (internal only)

`sendOutbound` (action; sends already-inserted rows in order, enforces opt-out /
demo allow-list / 24h window, retries 429/5xx/network at 1m, 5m, 30m, max 4
attempts), `loadContactForSend`, `loadContactByWaId` (used by `notifications.sendWhatsApp`
to apply the same STOP / demo / window gates), `recordSendResult`.

## `convex/whatsappAdmin.ts`

| Function | Kind | Permission |
| --- | --- | --- |
| `listConversations` | query | `whatsapp:view` |
| `getConversation` | query | `whatsapp:view` (includes internal notes) |
| `getStatus` | query | `whatsapp:view` (booleans and counts only, no secrets) |
| `sendReply` | mutation | `conversation:reply`; refuses OPTED_OUT / DEMO_RECIPIENT_BLOCKED / WINDOW_CLOSED; audited |
| `assign` | mutation | `conversation:assign`; audited |
| `setHandoff`, `resumeBot` | mutation | `conversation:reply`; audited |
| `setBotEnabled` | mutation | `whatsapp:manage`; audited |
| `resetDemo` | mutation | `whatsapp:manage`; demo mode only, `isDemo` rows only; audited |

Shared helpers: `convex/lib/crypto.ts` (HMAC + constant-time compare),
`convex/lib/enquiryCore.ts` (`createEnquiryCore`, used by `enquiries.submit`
and the bot), `convex/lib/whatsappOutbound.ts`, `convex/lib/settings.ts`.
New setting: `integrations.whatsappBotEnabled` (private, default false).

`whatsappAdmin.getConversation` also returns `tickets` (up to 10 `{_id, referenceId,
status, subject}` for the contact; empty unless the caller holds `ticket:view`).
`sendReply` now delegates to `convex/lib/whatsappReply.ts` (`sendStaffWhatsAppReply`,
`replyBlock`), shared with `supportTickets.replyViaWhatsApp` so the opt-out / demo /
24h-window gates are identical.

## `convex/supportTickets.ts`

Support tickets raised on WhatsApp (bot flow: `create_ticket` effect handled in
`whatsapp.applyBotStep`, max 5 per contact per hour, reference `TKT-YYYY-NNNNN`),
logged by staff, or (later) from a portal. Tables `supportTickets`,
`supportTicketEvents`. Every function starts with a permission helper; a role or
id argument is never trusted. Every state change writes a `supportTicketEvents` row
and an audit row (`ticket.created`, `ticket.status_changed`, `ticket.assigned`,
`ticket.priority_changed`, `ticket.replied`, `ticket.note_added`).

| Function | Kind | Permission / notes |
| --- | --- | --- |
| `listForAdmin({ paginationOpts, status?, customerType?, priority?, assignedTo? ("me" or user id), search? })` | query | `ticket:view`; paginated; `search` uses `search_tickets` over reference + booking reference + subject; list rows omit the description |
| `getForAdmin({ ticketId })` | query | `ticket:view`; `null` if missing; ticket + events + linked booking summary (needs `application:view_all`) + partner summary (needs `partner:view`) + WhatsApp messages incl. internal notes + `replyBlocked` (`{code,message}` or null) |
| `stats()` | query | `ticket:view`; counts per status (capped 500 each), active tickets by customer type, assigned-to-me, unassigned, urgent |
| `updateStatus({ ticketId, status, note? })` | mutation | `ticket:manage`; open / in_progress / waiting_for_customer / resolved / closed; resolved or closed may only go to open (reopen) or closed; throws `INVALID_TRANSITION` |
| `updatePriority({ ticketId, priority })` | mutation | `ticket:manage` |
| `assign({ ticketId, staffId \| null })` | mutation | `ticket:assign`; target must be active staff; notifies the assignee (`ticket.assigned`) |
| `addInternalNote({ ticketId, body })` | mutation | `ticket:manage`; "note" event + internal message on the conversation; never sent to the customer |
| `replyViaWhatsApp({ ticketId, body })` | mutation | `ticket:manage`; refuses `OPTED_OUT` / `DEMO_RECIPIENT_BLOCKED` / `WINDOW_CLOSED` / `NO_CONVERSATION`; moves open -> in_progress. Outside the 24h window no template is sent: approved Meta templates are a production requirement |
| `createManual({ customerType, category, description, subject?, priority?, bookingReference?, customerPhone? })` | mutation | `ticket:manage`; source "admin"; links the booking when the reference exists (identityVerified stays false) and an existing WhatsApp chat when the phone matches a contact |

Permissions: `ticket:view` and `ticket:manage` (support_agent and up), `ticket:assign`
(manager and up). Notification types: `ticket.created` (staff holding `ticket:view`,
in_app + email, dedupe `ticket:{id}:created:staff:{userId}`), `ticket.assigned`
(assignee, in_app). Helpers: `convex/lib/ticketCore.ts` (`findVerifiedApplication`
is the single "booking belongs to this WhatsApp number" rule, shared with the bot's
status lookup; `createTicketCore`, `recordTicketEvent`, `bumpOpenTicketsOnInbound`).
A booking reference typed in chat is linked (`applicationId`, `userId`, `partnerId`,
`identityVerified: true`) only when that rule passes; otherwise nothing is linked and a
staff-only note is added to the conversation. Bot menu: main menu now has Customer
Support (B2C), Partner Support (B2B), Check Booking Status, Raise a New Ticket and
Talk to Support Agent; apply and requirements live under the B2C sub-menu.

## `convex/http.ts`

| Route | Purpose |
| --- | --- |
| `POST /clerk-webhook` | Svix-verified. → `users.upsertFromClerk` / `deleteFromClerk`. |
| `POST /razorpay-webhook` | HMAC-verified. → `payments.handleWebhookEvent`. |
| `GET /whatsapp-webhook` | Meta verification handshake (`WHATSAPP_VERIFY_TOKEN`, constant-time). 403 on mismatch, 503 if unset. |
| `POST /whatsapp-webhook` | `x-hub-signature-256` HMAC of the raw body (`WHATSAPP_APP_SECRET`); 401 bad/missing, 503 if unset, 400 bad payload. → `whatsapp.ingestWebhook`. |
| `GET /health` | Liveness. |

## `convex/crons.ts`

- Daily: follow-up reminder notifications for leads due today.
- Daily: nudge customers whose applications sit in `documents_pending` > 3 days.
- Hourly: expire abandoned drafts older than 30 days (soft, notifies first).
