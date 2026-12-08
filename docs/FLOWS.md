# VisaDrive — End-to-end flows (B2C, B2B, WhatsApp, Admin)

> One document that walks through every flow in the product as the code
> implements it today (branch `feat/cinematic-marketing-redesign`, after commit
> `2af110b`). Function names are the real Convex exports; statuses are
> verbatim. Where the code has a gap, stub or inconsistency it is called out in
> a **⚠ Gap** note and collected again in [§9](#9-known-gaps--stubs).
>
> Binding function list: `docs/BACKEND_CONTRACT.md`. Conventions: `CLAUDE.md`.

## Contents

1. [System map](#1-system-map)
2. [Identity, roles & auth](#2-identity-roles--auth)
3. [B2C — customer flow](#3-b2c--customer-flow)
4. [Application status lifecycle](#4-application-status-lifecycle)
5. [Payments](#5-payments)
6. [B2B — partner (travel agent) flow](#6-b2b--partner-travel-agent-flow)
7. [WhatsApp — bot, inbox, notifications](#7-whatsapp--bot-inbox-notifications)
8. [Admin CRM, leads, notifications & crons](#8-admin-crm-leads-notifications--crons)
9. [Known gaps & stubs](#9-known-gaps--stubs)
10. [Environment variables](#10-environment-variables)
11. [File index](#11-file-index)

---

## 1. System map

```
                         ┌──────────────────────────── Convex backend ───────────────────────────┐
 Public site  ──────────►│ destinations · visaProducts · visaFAQs · enquiries.submit (public)     │
 app/(marketing)         │                                                                        │
                         │ users · applications · applicants · documents · documentRequests      │
 Customer portal ───────►│ payments · payments_node · notifications · conversations · messages   │
 app/(customer)          │                                                                        │
                         │ partners · partnerBookings · partnerPricing · partnerDocuments        │
 Partner portal  ───────►│                                                                        │
 app/partner             │ whatsapp · whatsappAdmin · whatsappSend                                │
                         │ admin (cron handlers) · auditLogs · internalNotes · appSettings       │
 Admin CRM       ───────►│                                                                        │
 app/admin               └───────▲──────────────────▲──────────────────▲─────────────────────────┘
                                 │ http.ts          │ http.ts          │ http.ts
                          /clerk-webhook   /razorpay-webhook   /whatsapp-webhook
                              Clerk            Razorpay        Meta WhatsApp Cloud API

 Outbound: Resend (email) · Razorpay Orders API · WhatsApp Graph API
```

**Golden rules that shape every flow** (from `CLAUDE.md`):

- Authorisation happens in Convex (`convex/lib/auth.ts`), never from client args.
- Money is integer paise; totals are recomputed server-side (`computePricing`).
- An application becomes *paid* only via `payments.markPaidInternal`.
- Document URLs come only from `documents.getSignedUrl` / `getPartnerSignedUrl`.
- A partner is resolved from the session (`requirePartner`), never from an argument.

---

## 2. Identity, roles & auth

### 2.1 Sign-up / sign-in

- Clerk hosted `<SignIn/>` / `<SignUp/>` in `app/(auth)`; `redirect_url` is preserved.
- `middleware.ts` protects `/dashboard`, `/apply`, `/checkout`, `/partner` (signed-in) and `/admin` (role claim → else `/dashboard`). Middleware is convenience only — Convex re-checks everything.

**The `users` row is created by `applyClerkIdentity` (convex/users.ts) via two paths:**

1. **Webhook** `POST /clerk-webhook` (svix-verified, `CLERK_WEBHOOK_SECRET`) → `users.upsertFromClerk` / `users.deleteFromClerk` (soft delete).
2. **Self-heal**: `hooks/use-current-user.ts` calls `users.syncFromClerk` if `users.current` is `null` while signed in.

`applyClerkIdentity`:
1. Match by `clerkId` → patch (revive if soft-deleted).
2. Else match by email (invited staff / `pending:<email>` placeholder) → link **only if Clerk says the email is verified**.
3. Else insert `role: "customer"`, `status: "active"`. Email = `SEED_SUPER_ADMIN_EMAIL` → `super_admin`.
4. New customer gets `user.registered` (in-app + `welcome` email).

### 2.2 Roles & permissions (`lib/constants/roles.ts`)

| Role | Rank | Adds |
|---|---|---|
| `customer` | 0 | — (no CRM permissions) |
| `partner` | 0 | — (granted only by `partners.setStatus` on approval) |
| `support_agent` | 10 | view applications/customers, enquiries view+manage, conversations, catalogue view, document view, partner view, whatsapp view |
| `visa_agent` | 20 | application update_status + upload_final, view_assigned, document review/request/download, payment view, analytics |
| `manager` | 30 | assign, bulk update, export, customer edit, enquiry assign/convert, catalogue edit/publish, `payment:record`, partner manage/export, whatsapp manage, staff/settings view |
| `admin` | 40 | delete, customer suspend, document delete, `payment:refund`, partner approve + pricing, staff manage, settings edit, audit view |
| `super_admin` | 50 | `staff:assign_role` |

Per-person tweaks: `staffProfiles.extra` / `revoked` via `resolvePermissions`.

### 2.3 Server auth helpers (`convex/lib/auth.ts`)

| Helper | Who passes |
|---|---|
| `requireUser` | any signed-in user |
| `requirePermission(p)` | staff holding `p` |
| `requireApplicationAccess(id, {write?})` | placing partner (`viaPartner`, must be tradeable) · owner customer · staff (`view_all`, or `view_assigned` + assigned). `write:true` ⇒ staff with `application:update_status` only |
| `requireBookingEditor` | the applicant side: owner or placing partner — never staff |
| `requireDocumentAccess` | same idea for a traveller document |
| `requirePartner` | approved partner; throws `NO_PARTNER_ACCOUNT` / `PARTNER_NOT_APPROVED` / `FORBIDDEN` |
| `requirePartnerDocumentAccess` | partner-doc owner, the partner, or staff with `partner:view` |

---

## 3. B2C — customer flow

### 3.1 Overview

```mermaid
flowchart LR
  A[Marketing site<br/>/destinations] --> B[Product page<br/>/destinations/slug/visa]
  B -->|Start your application| C[/apply?product=id/]
  B -->|Talk to an expert| L[/contact → enquiries.submit/]
  C -->|signed out| S[Sign-in / Sign-up] --> C
  C -->|createDraft| W[Wizard /apply/applicationId]
  W --> W1[1 Trip details] --> W2[2 Travellers] --> W3[3 Documents] --> W4[4 Review & submit]
  W4 -->|applications.submit| SUB[status: submitted]
  SUB -->|pay_now| CO[/checkout/id → Razorpay/]
  SUB -->|other modes| D[/dashboard/applications/id/]
  CO --> D
  D -->|staff move status| D
```

### 3.2 Discovery (public, no auth)

- Routes: `/`, `/destinations`, `/destinations/[slug]`, `/destinations/[slug]/[visaSlug]`, `/services`, `/services/[slug]`, `/how-it-works`, `/about`, `/contact`, `/privacy`, `/terms`, `/refund-policy`.
- Queries: `destinations.listPublished` (US always first), `destinations.getBySlug`, `visaProducts.getBySlug`, `visaProducts.listByDestinationSlug`, `visaProducts.searchForDiscovery` (from/to country, purpose → category, travel date advisory), `visaFAQs.listPublic`.
- Seeded catalogue rows have `isDemoContent: true` → "Sample data" badge.
- **The one apply entry point**: `components/marketing/visa-product-detail.tsx` → "Start your application" → `/apply?product=<visaProductId>`. Header "Start your journey" goes to `/destinations`.
- **Lead branch**: "Talk to an expert" → `/contact?destination=…&visa=…` → `enquiries.submit` (`source: "website_form"`); the help assistant submits with `source: "help_assistant"`. See [§8.3](#83-enquiries--leads).

### 3.3 Step 0 — draft creation (`app/(customer)/apply/page.tsx`)

- With `?product=` → auto-calls `applications.createDraft({ visaProductId, travellerCount: 1 })` → `/apply/{applicationId}`.
- Without it → catalogue (`searchForDiscovery`, limit 100) → customer picks a card → `createDraft`.

`applications.createDraft`:
1. `requireUser`; product must exist (`NOT_FOUND`) and be published (`PRODUCT_UNAVAILABLE`).
2. `travellerCount` clamped 1–20; `pricing = pricingForProduct(...)` → `computePricing`.
3. **Reuse**: an existing `draft` for the same product (`by_user_draft`) is re-priced and returned (`reused: true`).
4. Else insert: reference `VD-YYYY-NNNNN`, `status: "draft"`, `isDraft: true`, `currentStep: 1`, `paymentStatus: "not_required"` (free consultation) or `"unpaid"`, denormalised names/contact, document counters.

### 3.4 Wizard (`app/(customer)/apply/[applicationId]/page.tsx`)

Reads `applications.getDraft` (`requireBookingEditor`; margin stripped). A non-draft shows "already submitted". Live price in `BookingSummary` (client `computePricing`, display only).

| # | Step | Collected | Server calls |
|---|---|---|---|
| 1 | Trip details | traveller count, departure country, purpose, arrival/departure dates, travel history, previous rejection + note, phone | `applications.saveDraftStep` |
| 2 | Travellers | per traveller: names, DOB, gender, nationality, marital status, occupation, contact, address, passport no./issue/expiry/country/authority (mandatory set from `product.requiredApplicantFields`) | `applicants.upsert`, `applicants.remove`, `saveDraftStep` (count) |
| 3 | Documents | checklist from `visaRequirements` (per traveller when `appliesTo: "all"`) | `documents.generateUploadUrl` → PUT → `documents.attach`; `documents.remove` |
| 4 | Review & submit | summary + terms checkbox | `applications.submit({ acceptTerms: true })` |

Rules worth knowing:
- `saveDraftStep` is allow-listed — `status`, `paymentStatus`, `pricing`, `userId` can't be patched; re-prices when the traveller count changes; stamps `lastAutosaveAt`.
- "Autosave" = save on every step navigation, "Save and exit", traveller save and upload (no timer).
- `applicants.upsert`: first traveller auto-primary; max 20; `applicants.remove` refuses the last traveller and deletes their docs + blobs.
- Uploads: PDF/JPEG/PNG, max 10 MB (overridable per requirement). Never overwritten — old row `isCurrent: false`, new row `pending_review`, `version + 1`, `supersedesId`. Matching open `documentRequests` are auto-fulfilled. Assigned agent gets `documents.uploaded` (hourly dedupe).
- Customer can delete documents only while the application is a draft.

### 3.5 Submit (`applications.submit`)

1. `requireBookingEditor`; already submitted → idempotent return.
2. **Completeness gate** → `INCOMPLETE_APPLICATION { problems, applicants[], documents[] }` if: no applicants · count ≠ `travellerCount` · no primary · required field missing · mandatory doc missing (a `rejected` doc doesn't count) · terms not accepted. The UI jumps to the relevant step with a checklist.
3. **Freeze price** from the live product row × `applicants.length` (B2B: `resolvePartnerQuote` + `partnerMargin`).
4. Patch: `status: "submitted"`, `isDraft: false`, `submittedAt`, `termsAcceptedAt`; `paymentStatus` = `not_required` (free consultation / total ≤ 0) or `unpaid`.
5. `statusHistory` row (customer-visible), recount documents, `applicationCount + 1`.
6. Notify customer `booking.submitted` (in-app, email, WhatsApp) and managers+ `application.created`.
7. Returns `requiresPayment` (true only for `pay_now` + unpaid) → UI CTA goes to `/checkout/{id}`, else `/dashboard/applications/{id}`.

### 3.6 Customer dashboard (`app/(customer)/dashboard`)

| Page | What |
|---|---|
| `/dashboard` | recent applications, drafts, payments, unread notifications |
| `/dashboard/applications` | paginated `applications.listMine` |
| `/dashboard/applications/[id]` | details, travellers, documents (open via `getSignedUrl`), open document requests, progress (4 milestones), customer-visible timeline, payments, **Pay** button (`pay_now`), **Cancel** (reason required), generic upload when `customerCanUpload` |
| `/dashboard/notifications` | `notifications.listMine`, `markRead`, `markAllRead` |
| `/dashboard/payments`, `/dashboard/profile` | payment history; `users.updateProfile` |

**Cancellation** — `applications.cancelMine` (owner or placing partner) only from `draft`, `submitted`, `documents_pending`, `documents_submitted`, `additional_documents_requested`. Otherwise `CANCELLATION_CLOSED`. Writes visible timeline + audit `application.cancelled`. No refund, no notification.

> ⚠ Gap — after submission, the dashboard upload is a single generic dropzone (`documentKey: "other"`, no traveller). Slot-aware re-upload of a rejected document exists only inside the draft wizard.

---

## 4. Application status lifecycle

Source: `lib/constants/statuses.ts`.

| Status | Customer label | Terminal | Customer/partner may upload & edit travellers | Customer may cancel |
|---|---|---|---|---|
| `draft` | Draft | | ✓ | ✓ |
| `submitted` | Application created | | ✓ | ✓ |
| `documents_pending` | Awaiting your documents | | ✓ | ✓ |
| `documents_submitted` | Documents submitted | | ✓ | ✓ |
| `under_review` | Under review | | ✓ | |
| `additional_documents_requested` | Action needed from you | | ✓ | ✓ |
| `ready_for_processing` | Ready for processing | | | |
| `appointment_scheduled` | Appointment scheduled | | | |
| `visa_processing` | With the authorities | | | |
| `approved` | Approved | | | |
| `rejected` | Not approved | ✓ | | |
| `completed` | Completed | ✓ | | |
| `cancelled` | Cancelled | ✓ | | |
| `on_hold` | On hold | | ✓ | |

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> submitted : customer/partner submit
  draft --> cancelled
  submitted --> documents_pending
  submitted --> under_review
  documents_pending --> documents_submitted
  documents_pending --> under_review
  documents_submitted --> under_review
  documents_submitted --> additional_documents_requested
  under_review --> additional_documents_requested
  under_review --> ready_for_processing
  under_review --> rejected
  additional_documents_requested --> under_review
  additional_documents_requested --> documents_submitted
  ready_for_processing --> appointment_scheduled
  ready_for_processing --> visa_processing
  appointment_scheduled --> visa_processing
  appointment_scheduled --> approved
  appointment_scheduled --> rejected
  visa_processing --> approved
  visa_processing --> rejected
  approved --> completed
  rejected --> completed
  completed --> [*]
  cancelled --> [*]
```

Also: every non-terminal status except `draft` → `on_hold` and → `cancelled` (except `approved`/`rejected`, which can go `on_hold` but not `cancelled`); `on_hold` → back to `submitted` … `visa_processing` or `cancelled`.

**Who moves what**

| Move | By | Function |
|---|---|---|
| `draft → submitted` | customer / placing partner | `applications.submit` |
| → `cancelled` (early states) | customer / placing partner | `applications.cancelMine` |
| `draft → cancelled` (abandoned 30 d + 7 d grace) | cron | `admin.sweepAbandonedDrafts` |
| everything else | staff (`application:update_status`, visa_agent+) | `applications.updateStatus` (note, `visibleToCustomer`, `force`) |
| bulk | manager+ | `applications.bulkUpdateStatus` (backend only) |
| → `completed` | staff | `applications.markCompleted` (backend only) |

`applyStatusChange` (shared): patch status + timestamps → `statusHistory` → audit `application.status_changed` (+ `status_forced` when forced) → if visible, `application.status_changed` notification (in-app + email, dedupe `app:{id}:status:{to}`) → B2B copy to the partner → partner recount on `cancelled`/`completed`.

> ⚠ Gap — the lifecycle is **manual**. Payment, document approval and final-document upload never move the status. After checkout the status stays `submitted` even though the toast says "now being processed".
>
> ⚠ Gap — dedupe is per (application, status), so re-entering a status (e.g. an `on_hold` cycle) does not re-notify the customer.

---

## 5. Payments

### 5.1 Pricing (`lib/helpers/pricing.ts` → `computePricing`)

```
per traveller  = governmentFee + serviceFee          (or promoPrice if promo live; govt fee kept)
gross          = per traveller × travellers + additionalCharges
subtotal       = gross − discount                     (discount always 0 today)
tax            = round(subtotal × taxPercent / 100)
total          = subtotal + tax                       (all integer paise)
```

Recomputed server-side in `createDraft`, `saveDraftStep` (count change), `submit`, `payments.prepareOrderInternal`, and for B2B in `resolvePartnerQuote`.

### 5.2 Payment modes (per product)

| Mode | Behaviour |
|---|---|
| `pay_now` | online Razorpay checkout from the portal |
| `pay_after_confirmation` | not blocked server-side, but the portal shows no Pay button ⚠ |
| `manual_offline` | Razorpay refused (`PAYMENT_MODE_OFFLINE`); collect via `recordManualPayment` |
| `free_consultation` | `paymentStatus: "not_required"` |

### 5.3 Razorpay checkout sequence

```mermaid
sequenceDiagram
  participant C as Customer (browser)
  participant X as Convex
  participant R as Razorpay
  C->>X: payments.createRazorpayOrder({applicationId})  (no amount arg)
  X->>X: prepareOrderInternal — owner only, recompute total, reuse/insert payments row (created)
  X->>R: payments_node.createOrder(amount paise, receipt)
  X->>X: attachOrderInternal — razorpayOrderId, status pending
  X-->>C: {razorpayOrderId, keyId, amount, prefill}
  C->>R: Checkout.js (theme #C62222)
  R-->>C: payment_id + signature
  C->>X: payments.verifyRazorpayPayment  (HMAC orderId|paymentId)
  X->>X: markPaidInternal(source verify)
  R->>X: POST /razorpay-webhook (payment.captured / order.paid / payment.failed)
  X->>X: verify RAZORPAY_WEBHOOK_SECRET → handleWebhookEvent → markPaidInternal / markFailedInternal
```

- `prepareOrderInternal` refuses: non-owner (`FORBIDDEN` — staff and partners can't start checkout), draft (`NOT_SUBMITTED`), `ALREADY_PAID`, `PAYMENT_NOT_REQUIRED`, offline modes, untradeable partner.
- `markPaidInternal` is idempotent (same provider event / same Razorpay payment / row already paid → `duplicate`; unknown order → never fabricated). On success: row `paid` → `rollUpApplicationPayment` → audit `payment.verified` → `payment.received` notification (dedupe `payment:{id}:received`, so verify + webhook send one notice).
- Webhook: missing secret → 503, bad signature → 400, handler error → 500 (Razorpay retries). Refund/settlement/dispute events are acknowledged and ignored.
- Payment row statuses: `created`, `pending`, `paid`, `failed`, `refunded`, `partially_refunded`, `cancelled`.
- Application `paymentStatus` roll-up: `unpaid` / `pending` / `failed` / `partially_paid` / `paid` / `partially_refunded` / `refunded` / `not_required`.

### 5.4 Manual payments & refunds (backend only ⚠ no UI)

- `payments.recordManualPayment` (`payment:record`, manager+) — bank transfer, cash, offline UPI, cheque, other → `paid` row, audit, `payment.received`.
- `payments.recordRefund` (`payment:refund`, admin+) — ledger entry only: **does not call Razorpay**, does not notify the customer.

---

## 6. B2B — partner (travel agent) flow

Key idea: **there is no second booking system.** A partner books through the same `applicants.upsert`, `documents.attach`, `applications.submit` and `applications.cancelMine` as the B2C wizard. The differences: `applications.partnerId` is set, `pricing.total` is the *partner price*, `partnerMargin` is frozen on the row, and access goes through `viaPartner`.

### 6.1 Overview

```mermaid
flowchart TD
  R[/partner/register<br/>partners.register/] --> P[status: pending<br/>code VDP-0001]
  P --> D[Upload business docs<br/>partnerDocuments.attach]
  P --> A{Admin<br/>partners.setStatus}
  A -->|approved| OK[role → partner<br/>canTrade]
  A -->|rejected + reason| RJ[re-apply via register]
  OK --> N[/partner/bookings/new/]
  N --> N1[1 Service + travellers count] --> N2[2 Customer → createDraft] --> N3[3 Travellers] --> N4[4 Documents] --> N5[5 Review → applications.submit]
  N5 --> S[status: submitted<br/>partnerMargin frozen]
  S --> T[Traveller pays via own portal checkout]
  S --> ST[Staff move status → partner + traveller notified]
```

### 6.2 Registration & approval

**Entry**: header link "Partner With Us" → `/partner/register` (`components/partner/partner-business-form.tsx`).

Collected: `agencyName`*, `businessType`* (`travel_agency`, `tour_operator`, `corporate`, `freelance_agent`, `education_consultant`, `other`), `gstNumber` (shape-checked), `panNumber`, `website`, address*, city*, state, postal code, country*, contact person*, contact email*, contact phone*, alternate phone. (* required)

`partners.register` (signed-in user):
1. Already `approved`/`suspended` → `ALREADY_A_PARTNER`.
2. Existing `pending`/`under_review`/`rejected` row → patch, back to `pending` (re-submission).
3. Else allocate `partnerCode` (`VDP-0001`…), insert `status: "pending"`, `defaultMarkupPercent: 0`.
4. Audit `partner.registered`; notify staff with `partner:approve` (`partner.registration_received`).
5. The login stays `role: "customer"` until approved.

**Partner statuses** and transitions:

| Status | canTrade | → can move to |
|---|---|---|
| `pending` | | `under_review`, `approved`, `rejected` |
| `under_review` | | `approved`, `rejected`, `pending` |
| `approved` | ✓ | `suspended` |
| `rejected` | | `under_review`, `approved` |
| `suspended` | | `approved`, `rejected` |

`partners.setStatus` (`partner:approve`, admin+) — `rejected`/`suspended` need a reason (shown to partner). **The only place the `partner` role is granted/revoked**: approved → `users.role = partner`; anything else → `customer` (staff logins untouched). Notifies on approved / rejected / suspended.

Other admin paths: `createByAdmin` (phone-in partners, optional `approveNow`), `prepareLogin` → `POST /api/admin/partners/login` (creates Clerk login, password shown once) → `linkLogin`; `updateByAdmin`, `setInternalNote` (never shown to partner), `setDefaultMarkup`, `remove` (soft delete), `recount`, `exportCsv`.

Self-edit `partners.updateMyProfile`: changing `agencyName`, `gstNumber` or `businessType` drops an approved partner to `under_review` (can't trade until re-approved).

**Business documents** (`convex/partnerDocuments.ts`): kinds `business_registration` (mandatory label), `gst_certificate`, `pan_card`, `address_proof`, `iata_certificate`, `other`; statuses `pending_review`, `verified`, `rejected`. Versioned like traveller docs. Admin `review` sets verified/rejected. Opened only through `documents.getPartnerSignedUrl`.

> ⚠ Gap — approval is not gated on documents, and a document review verdict does not notify the partner.

### 6.3 Partner portal (`app/partner`)

`PartnerShell` calls `partners.myProfile`: no profile → "not a partner"; `!canTrade` → pending state (status, reason, doc counts); else full portal.

| Page | Shows | Calls |
|---|---|---|
| `/partner/dashboard` | KPIs (total, pending, completed, volume), 30-day trend, margin card, unfinished drafts, recent bookings | `partners.myDashboard`, `partnerBookings.listMyDrafts` |
| `/partner/bookings` | paginated list, status chips, search | `partnerBookings.listMine` |
| `/partner/bookings/new` | 5-step wizard | see 6.5 |
| `/partner/bookings/[id]` | travellers (passport masked), documents, document-request banner, upload, customer-visible timeline, "Your margin", payment badge, cancel | `partnerBookings.getMine`, `applications.cancelMine`, `documents.*` |
| `/partner/customers` | customer book, add/edit/archive, history | `listMyCustomers`, `upsertCustomer`, `archiveCustomer`, `myCustomer` |
| `/partner/pricing` | read-only: base price, customer price, margin | `partnerPricing.myCatalogue` |
| `/partner/profile` | KPIs, rate card, business details, documents | `myProfile`, `updateMyProfile` |

### 6.4 Partner pricing & margin

`lib/helpers/partner-pricing.ts` (maths) + `convex/lib/partners.ts` (`resolvePartnerRule`, `resolvePartnerQuote`, `marginSnapshot`).

- **Base price** = normal `computePricing` total → what VisaDrive charges the partner.
- **Partner price** = what the end customer pays (= `pricing.total`, = what Razorpay is asked for).
- **Margin** = partner price − base price (includes GST on the markup).

Rule resolution, narrowest first:
1. Active `partnerPricing` row for (partner, product) → `source: "product"`.
2. Partner `defaultMarkupPercent > 0` → `source: "default"`.
3. Nothing → base price, margin 0 → `source: "base"`.

Modes: `markup_percent` (≤ 200%), `markup_amount` (paise per traveller, ≤ ₹5,00,000), `fixed_price` (replaces per-traveller fee; can't go below the government fee). Markups are added as additional charges so GST applies.

Admin: `partnerPricing.setRule`, `clearRule` (soft), `bulkSetForDestination` (no fixed price), `listForPartner`; `partners.setDefaultMarkup`. Changes notify the partner `partner.pricing_updated` (in-app) — except `clearRule`.

**When `partnerMargin` is written**: `createDraft` → `applications.submit` (**final freeze**, using the real applicant count) → re-synced in `payments.prepareOrderInternal` if rates changed before payment. Never rewritten after payment.

**Who sees the margin**: partner (own bookings), staff with `partner:pricing`. Stripped (`withoutMargin`) from every traveller-facing read.

### 6.5 New booking wizard (`/partner/bookings/new`)

URL params `?draft=`, `?product=`, `?customer=`.

1. **Service** — pick product + traveller count; live quote `partnerPricing.myProduct`.
2. **Customer** — existing (`listMyCustomers`) or new (name, email, phone, reference). Continue → `partnerBookings.createDraft`:
   - Product published, customer belongs to this partner (or new → `resolveCustomerUser`: link existing `users` row by email, or insert placeholder `clerkId: "pending:<email>"`; staff emails refused).
   - Quote via `resolvePartnerQuote`; reuse an open matching draft; else insert application with `partnerId`, `createdByPartnerUserId`, `userId = traveller`, status `draft`. Audit `partner.booking_created`.
3. **Travellers** — `applicants.upsert` / `remove`.
4. **Documents** — `documents.generateUploadUrl` / `attach` / `remove`.
5. **Review** — base price, "Your customer pays", "Your margin"; checkbox "Confirm your customer has agreed to the terms" → `applications.submit`.
   - On submit (B2B extras): `onPartnerBookingSubmitted` → partner customer `bookingCount`, `recountPartner`, partner notified `partner.booking_created`; traveller notified `booking.submitted`; staff `application.created`.
- **Discard** a draft → `partnerBookings.discardDraft` (→ `cancelled`, hidden timeline row, audit).

**Ownership**: the *traveller* owns the application (`userId`); the partner is recorded in `partnerId`. A traveller who later signs up with that email sees the booking in their own portal (placeholder reconciled by `applyClerkIdentity`), without the margin.

### 6.6 After submission — what a partner can / cannot do

| Can | Cannot |
|---|---|
| Upload documents while `customerCanUpload` (see §4 table) | Change any status (`write:true` refused) |
| Cancel in `submitted`, `documents_pending`, `documents_submitted`, `additional_documents_requested` | See internal timeline, internal notes, assigned agent, payment rows |
| See customer-visible timeline, document requests, margin | Start a Razorpay checkout (owner only) |
| Manage own customers | Set prices / markup (read-only catalogue) |
| | Delete documents after submission |
| | Reach another partner's customers/bookings/docs |
| | Do anything at all unless `status === "approved"` |

### 6.7 B2B money flow

- The **end traveller** pays the full partner price through the normal B2C checkout (`/checkout/[id]`), or staff record a manual payment.
- The partner page has no Pay button; there is no payment link.

> ⚠ Gap — there is no partner settlement: no invoice, payout, wallet, credit limit or commission ledger. `partnerMargin` is a reporting figure only; nothing pays the agent their margin. `payment.requested` is defined but never dispatched.

### 6.8 Admin side of B2B

- `/admin/partners` — KPIs (`partners.overview`), list (`listForAdmin`), CSV export, "Add partner" dialog.
- `/admin/partners/[id]` — tabs **Overview** (status actions, default markup, internal note, create login, remove) · **Bookings** · **Customers** · **Pricing & margins** · **Documents** (review) · **Activity** (audit trail = partner timeline).
- B2B bookings live in the normal `/admin/applications` list with a B2B marker + partner name; detail page shows a "Partner (B2B)" card and base / partner price / margin rows (margin only with `partner:pricing`). ⚠ no partner filter on the applications list.
- Lifetime counters on the partner row (`bookingCount`, `customerCount`, `grossVolume`, `grossMargin`) rebuilt by `recountPartner` (excludes drafts + cancelled).

### 6.9 Partner notifications

| Type | When | Channels |
|---|---|---|
| `partner.registration_received` (to staff) | register / re-review | in-app, email |
| `partner.approved` | setStatus / createByAdmin | in-app, email, WhatsApp |
| `partner.rejected` | setStatus | in-app, email |
| `partner.suspended` | setStatus | in-app, email |
| `partner.booking_created` | submit (value + margin) | in-app, email, WhatsApp |
| `partner.documents_requested` | staff creates a document request | in-app, email, WhatsApp |
| `partner.booking_status_changed` | visible status change | in-app, email |
| `partner.booking_completed` | → `completed` | in-app, email, WhatsApp |
| `partner.pricing_updated` | setRule / bulk / default markup | in-app |

All partner emails use the generic template (no `partner_*` templates).

---

## 7. WhatsApp — bot, inbox, notifications

### 7.1 Architecture

```
Meta Cloud API ─► GET/POST /whatsapp-webhook  (convex/http.ts)
  GET : verify token handshake (WHATSAPP_VERIFY_TOKEN)
  POST: HMAC-SHA256 on raw body (WHATSAPP_APP_SECRET) → normaliseWebhookDetailed
        → whatsapp.ingestWebhook  (whatsappWebhookEvents ledger, dedupe)
           ├─ message → whatsapp.processMessage   (contact, conversation, inbound row, STOP/START)
           │              └─ bot allowed? → whatsapp.runBot → whatsapp.applyBotStep
           │                                   → lib/whatsapp/engine.ts step() (pure state machine)
           │                                   → queueOutbound → whatsappSend.sendOutbound → Graph API
           └─ status  → whatsapp.processStatus    (sent/delivered/read/failed onto messages row)

Staff  : /admin/whatsapp → convex/whatsappAdmin.ts
System : notifications.dispatch → notifications.sendWhatsApp (free text, same send policy)
```

### 7.2 Inbound processing

**Webhook (`convex/http.ts`)**
- GET: `hub.mode=subscribe` + constant-time token match → echo challenge; else 403; unset token → 503.
- POST: unset `WHATSAPP_APP_SECRET` → 503 · missing/bad `x-hub-signature-256` → 401 · bad JSON/shape → 400 · ingest error → 500 (Meta retries) · OK → 200.
- Normaliser: text capped 4096; interactive replies keep id + title; media → `unsupported` (type only, never media ids/URLs); max 100 items; items for a different `phone_number_id` skipped.

**`whatsapp.ingestWebhook`** — dedupe key `msg:<wamid>` / `st:<wamid>:<status>`; new event `pending` → schedules `processMessage` / `processStatus`. Stale pending events (> 2 min, < 5 attempts) are retried.

**`whatsapp.processMessage`**
1. Validate sender (7–15 digits).
2. Find/create `whatsappContacts` row (by `waId`): `botState: "welcome"`, `optedOut: false`, `humanHandoff: false`, `language: "en"`; update `lastInboundAt`.
3. Find/create the **one rolling conversation** per contact (`channel: "whatsapp"`, `customerEmail: ""`); a resolved/closed one re-opens.
4. Rate limit: ≥ 30 inbound messages/min → message stored, bot silent.
5. Store inbound `messages` row (idempotent on wamid), `unreadForStaff + 1`.
6. **STOP / UNSUBSCRIBE** always honoured here (→ `optedOut: true`). If the bot won't run, **START / SUBSCRIBE** is applied here too.
7. Bot runs only if: env `WHATSAPP_BOT_ENABLED=true` **and** setting `integrations.whatsappBotEnabled = true` (default **false**) **and** not rate-limited.

A contact is **not** a user account — `linkedUserId` grants no access (and is never set today).

### 7.3 The bot (state machine)

Files: `lib/whatsapp/engine.ts` (pure `step()`), `copy.ts`, `catalogue.ts`, `builders.ts`, `types.ts`; orchestrated by `whatsapp.applyBotStep` (one transaction → replies queued + event `done`, so a replay can't reply twice).

**States**: `welcome`, `menu`, `destination_p<N>`, `req_destination_p<N>`, `req_followup`, `category`, `duration`, `travel_date`, `travellers`, `full_name`, `email`, `confirm`, `edit_choice`, `status_reference`, `handoff`.

**Order of handling each message**
1. Opted out → only START/SUBSCRIBE gets a reply (re-subscribe → menu); everything else silent.
2. In `handoff` → bot silent; only STOP (opt out) and `menu`/`restart` (leave handoff) act.
3. Media → "please don't send passport photos here, use the secure portal".
4. Global words: `stop`/`unsubscribe` → opt out · `menu`/`hi`/`hello`/`hey`/`start`/`restart` → main menu · `back` → previous step · `agent`/`human`/`support` → handoff.
5. Otherwise the current state's handler. Options accept the button/list id, a number, or the exact title.

```mermaid
flowchart TD
  M[menu<br/>Hi, welcome to VisaDrive!] -->|Apply for New Visa| D[destination_pN]
  M -->|Visa Requirements| RD[req_destination_pN]
  M -->|Check Booking Status| SR[status_reference]
  M -->|Talk to Support| H[handoff]
  RD --> RF[req_followup<br/>link to /destinations/slug<br/>no fees quoted]
  RF -->|Start enquiry| C
  RF -->|Main menu| M
  D --> C[category] --> DU[duration] --> TD[travel_date] --> TR[travellers] --> FN[full_name] --> EM[email] --> CF{confirm}
  CF -->|Confirm| ENQ[create_enquiry → ENQ ref] --> M
  CF -->|Edit| EC[edit_choice] -->|re-ask one field| CF
  CF -->|Cancel| M
  SR -->|VD-YYYY-NNNNN| LK[lookup_status] --> M
  H -->|customer types menu / staff Hand bot back| M
```

| Step | Input / validation |
|---|---|
| `destination_pN` | published destinations, 9 per page + "More countries"; free text matches name/slug/unique partial |
| `category` | distinct published product categories (Tourist, Business, Student, …) |
| `duration` | Up to 30 days / 31–90 / more than 90 / Not sure yet |
| `travel_date` | DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY or "15 Jan 2027"; future, ≤ 2 years; stored as IST midnight |
| `travellers` | 1–20 |
| `full_name` | 2–80 chars, letters + `. ' ’ -` |
| `email` | valid email, lowercased |
| `confirm` | summary + Confirm / Edit / Cancel |

**Effects (`applyBotStep`)**

- **`create_enquiry`** — max 5 per contact per hour. Calls the shared `createEnquiryCore` (same as the website form): ENQ reference, `source: "whatsapp"`, `leadStatus: "new"`, phone `+<waId>`, subject "WhatsApp enquiry: <Country> (<category>)"; staff with `enquiry:view` notified; audit `enquiry.created_whatsapp`; conversation linked to the enquiry; customer gets the ENQ reference. If the typed email matches an existing account → internal staff note only ("unverified, not linked").
- **`lookup_status`** — finds `applications.by_referenceId`; answers **only** if it is not a draft and `customerPhone` normalises to exactly this WhatsApp number → "Your booking … is currently: <customer label>". Any mismatch gets the same generic "couldn't find a matching booking" reply (no enumeration). This is the only application data the bot can reveal.
- **`handoff`** — `humanHandoff: true`, conversation `open` + `high` priority, staff with `conversation:reply` notified (in-app), customer told the team will reply in office hours.
- **`opt_out` / `opt_in`** — flip `optedOut`; the STOP acknowledgement is the one message allowed through an opt-out.

The bot never quotes fees, processing times or document lists (rule 5) — it links to `/destinations/<slug>`. It never creates users, drafts or applications. English only.

**Failure handling** — a bot step that throws → `markBotFailed`: event `failed`, contact forced to `handoff`, conversation high priority, staff alerted once. Cron `sweepStuckEvents` (every 10 min) does the same for events stuck `pending` > 10 min. The customer gets no fallback reply.

### 7.4 Staff inbox (`/admin/whatsapp`, `convex/whatsappAdmin.ts`)

UI: connection strip (connected / demo mode / bot active pill, "Bot replies" switch, reset demo) · stat cards · conversation list (handoff / opted-out badges, unread) · thread (delivery ticks, internal notes shown) · details (contact, linked enquiry, Take over / Hand bot back, Assign).

| Function | Permission | Does |
|---|---|---|
| `listConversations` | `whatsapp:view` | paginated WhatsApp threads + contact flags |
| `getConversation` | `whatsapp:view` | thread (last 300 msgs incl. internal notes), contact, enquiry |
| `getStatus` | `whatsapp:view` | connected, demo mode, bot env/setting/active, counts |
| `sendReply` | `conversation:reply` | send policy check first (`OPTED_OUT`, `DEMO_RECIPIENT_BLOCKED`, `WINDOW_CLOSED`), queue, audit `whatsapp.reply_sent` |
| `assign` | `conversation:assign` | assign to active staff, audit |
| `setHandoff` | `conversation:reply` | "Take over" → bot silent, audit |
| `resumeBot` | `conversation:reply` | "Hand bot back" → state `menu`, audit |
| `setBotEnabled` | `whatsapp:manage` | toggles `integrations.whatsappBotEnabled`, audit |
| `resetDemo` | `whatsapp:manage` | demo mode only; deletes demo contacts/threads/unconverted enquiries in bounded batches |

`messages.send` refuses WhatsApp threads (`WHATSAPP_THREAD`) — staff must use `sendReply`.

> ⚠ Gap — no internal-note composer, no resolve/close, no `markRead` in the WhatsApp inbox; bot staff alerts link to `/admin/conversations`, which has no thread view.

### 7.5 Outbound & send policy

`queueOutbound` (`convex/lib/whatsappOutbound.ts`) writes every outbound `messages` row first (so the thread is complete even if Meta is down), then schedules **one** ordered `whatsappSend.sendOutbound` action.

`checkSendPolicy` (`lib/whatsapp/policy.ts`), in order:
1. `OPTED_OUT` (unless it is the STOP acknowledgement)
2. `DEMO_RECIPIENT_BLOCKED` (demo mode and number not in `WHATSAPP_TEST_RECIPIENTS`)
3. `WINDOW_CLOSED` — free-form text needs an inbound message in the last **24 h**; templates bypass this.

`sendOutbound`: Graph API `POST /<phoneNumberId>/messages` (text / buttons / list / template) → success stores wamid + `sent`; 429/5xx/network → retry after 60 s, 5 min, 30 min (max 4 attempts); other errors → `failed` with code/title (token redacted). Delivery receipts arrive via the webhook and only move forward (sent → delivered → read; `failed` wins).

### 7.6 System notifications on WhatsApp

`notifications.sendWhatsApp` sends free-form text built by `lib/notifications/whatsapp.ts`, through the same send policy, for types whose default channels include WhatsApp: `booking.submitted`, `document.rejected`, `documents.additional_requested`, `application.completed`, `application.final_document_ready`, `partner.approved`, `partner.booking_created`, `partner.documents_requested`, `partner.booking_completed`. (Payment received/failed and ordinary status changes are in-app + email only.)

> ⚠ Gap — no template is ever sent, so these notifications only reach someone who messaged the business in the last 24 h. They also don't appear in the staff inbox thread, aren't retried, and aren't delivery-tracked. `notifications.whatsappEnabled` / `integrations.whatsappCloudEnabled` settings are never read, and `users.whatsappOptIn` isn't enforced for these (non-optional) types.

### 7.7 Setup tooling

- `npm run whatsapp:env` — pushes whitelisted `WHATSAPP_*` keys from `.env.local` to Convex (`-- --prod` for production).
- `npm run whatsapp:setup` — env sync + `tools/configure-whatsapp-meta.mjs` (subscribes the app to `messages` for the WABA). ⚠ Default App ID and callback URL are hardcoded to a dev deployment — check before production.

---

## 8. Admin CRM, leads, notifications & crons

### 8.1 Applications in the CRM

- `/admin/applications` — `applications.listForAdmin` (search, status, payment status, include drafts; backend also supports destination, agent, date range, sort). Shows agent + B2B partner name.
- `/admin/applications/[id]` — Customer (`users.updateCustomer`), Trip (`applications.updateTripDetails`, audited), Travellers (`applicants.upsert/remove`), Documents (`DocumentViewer` → `documents.review`, `getSignedUrl`), document requests (read-only list), full timeline (incl. hidden rows), **Update status** (note, visible-to-customer, force), **Assign** (`applications.assignAgent`, manager+, notifies agent), Payment (read-only), Partner card (B2B).

**Document review** (`documents.review`, visa_agent+): `approved` / `rejected` / `replacement_requested` (reason required) → recount, audit, notify (`document.approved` in-app optional; `document.rejected` in-app + email + WhatsApp). Status unchanged.

**Document requests** (`documentRequests.create`, `document:request`): reason, optional traveller and due date → `open`, audit, notify customer (+ partner copy). Auto-fulfilled when a matching upload arrives. Status unchanged.

**Final visa document** (`applications.uploadFinalDocument`): stored + mirrored as an approved `final_visa_document` row → customer downloads via `getSignedUrl`; `application.final_document_ready` notification.

> ⚠ Backend only, no UI yet: `documentRequests.create/cancel`, `uploadFinalDocument`, `markCompleted`, `bulkUpdateStatus`, `recordManualPayment`, `recordRefund`, `internalNotes.*`, `messages.*`, customer `conversations.*`, application CSV export.

### 8.2 Messages & conversations (portal channel)

Backend: `conversations.createForApplication`, `listMine`, `getMine`, `listForAdmin`, `getForAdmin`, `updateStatus`, `assign`, `markRead`; `messages.listByConversation` (strips `isInternal` for customers), `send`, `sendInternalNote`. Statuses `open`, `pending`, `resolved`, `closed`.

> ⚠ Gap — no customer `/dashboard/messages` route and no `/admin/conversations/[id]` route exist, so portal messaging has no UI and notification links to them are dead. `/admin/conversations` is a list only.

### 8.3 Enquiries / leads

Sources: `website_form`, `whatsapp`, `phone`, `referral`, `walk_in`, `help_assistant`, `other`.
Lead statuses: `new` → `contacted` → `follow_up_required` → `qualified` → `converted` / `lost`.

```mermaid
flowchart LR
  W[Website /contact<br/>enquiries.submit] --> CORE[createEnquiryCore<br/>ENQ-YYYY-NNNNN, leadStatus new]
  H[Help assistant] --> CORE
  B[WhatsApp bot confirm] --> CORE
  CORE --> N[notify staff with enquiry:view]
  N --> A[/admin/enquiries<br/>assign · status · follow-up/]
  A --> CV[convertToApplication<br/>link/placeholder user → converted]
```

- `enquiries.submit` (public): sanitised, rate-limited per email, `source: "whatsapp"` coerced to `website_form` (only the bot can stamp WhatsApp).
- Admin: `updateLeadStatus` (`lost` needs reason), `assign` (notifies), `setFollowUp`, `recordContactAttempt`, `convertToApplication` (links/creates a `pending:` user; WhatsApp leads need an explicit user — `USER_REQUIRED`), `exportCsv`.

> ⚠ Gap — `convertToApplication`, `recordContactAttempt` and `exportCsv` have no UI, and conversion doesn't create a draft application — lead → booking is a stub.

### 8.4 Notifications pipeline

`internal.notifications.dispatch` / `dispatchToStaff` → `dispatchOne`:
1. Dedupe on `notifications.by_dedupeKey` — a repeat key does nothing (this is what stops a retried webhook emailing twice).
2. `resolveChannels` — type's default channels; drop email if no email (or marketing opt-out on optional types); drop WhatsApp if phone doesn't normalise (or no opt-in on optional types).
3. Insert in-app row; schedule `sendEmail` (Resend) and/or `sendWhatsApp`. Delivery failures are recorded, never roll back the business transaction.

| Customer event | Channels | Dedupe key |
|---|---|---|
| `user.registered` | in-app, email | `user:{id}:registered` |
| `booking.submitted` | in-app, email, WhatsApp | `app:{id}:submitted` |
| `payment.received` | in-app, email | `payment:{id}:received` |
| `payment.failed` | in-app, email | `payment:{id}:failed:{event}` |
| `document.approved` (optional) | in-app | `doc:{id}:approved` |
| `document.rejected` | in-app, email, WhatsApp | `doc:{id}:rejected` |
| `documents.additional_requested` | in-app, email, WhatsApp | `docreq:{id}` |
| `application.status_changed` | in-app, email | `app:{id}:status:{to}` |
| `application.completed` | in-app, email, WhatsApp | `app:{id}:completed` |
| `application.final_document_ready` | in-app, email, WhatsApp | `app:{id}:finaldoc` |
| `application.documents_reminder` | in-app, email | `app:{id}:docreminder:{day}` |
| `payment.requested` | ⚠ defined, never sent | — |

Staff events: `enquiry.received`, `enquiry.assigned`, `application.created`, `application.assigned`, `documents.uploaded`, `conversation.customer_replied`, `lead.follow_up_due`, `partner.registration_received`.

### 8.5 Crons (`convex/crons.ts`, handlers in `convex/admin.ts` / `convex/whatsapp.ts`)

| Job | Schedule | Does |
|---|---|---|
| lead follow-up reminders | daily 09:00 IST | `lead.follow_up_due` to the assignee of leads due today |
| documents pending nudge | daily 10:30 IST | reminds customers stuck in `documents_pending` > 3 days |
| abandoned draft sweep | hourly | drafts idle 30 days → warn; after 7 more days → `cancelled` |
| whatsapp stuck events | every 10 min | fail stuck inbound events, hand off, alert staff |

### 8.6 Audit

`recordAudit` (`convex/lib/audit.ts`) covers status changes, assignments, cancellations, document reviews/requests, payments, refunds, enquiries, partner actions, WhatsApp replies/handoffs/settings. Viewer: `/admin/audit` (`audit:view`, admin+). Partner activity tab reads the same log.
Not audited: `submit` (timeline only), `saveDraftStep`, customer traveller edits, `archiveCustomer`, partner `setInternalNote` (deliberate).

---

## 9. Known gaps & stubs

Collected from the sections above, roughly by impact.

**Money**
1. B2B has no settlement — no partner invoice, payout, wallet or commission ledger; margin is reporting only.
2. `payment.requested` never dispatched → `pay_after_confirmation` and `manual_offline` products have no "request payment" step.
3. `recordManualPayment` and `recordRefund` have no UI; refunds don't call Razorpay or notify the customer; Razorpay refund webhooks are ignored.
4. Checkout "Request a payment link" opens `wa.me` with no business number.

**Lifecycle**
5. Status changes are fully manual — payment, document approval and final document never advance the status.
6. Status-change notification dedupe per (application, status) swallows re-entries.
7. Partner cancel card shows in `under_review` / `on_hold`, but the server refuses there.

**UI not wired to existing backend**
8. Document requests, final document upload, mark completed, bulk status, internal notes, application CSV export.
9. Portal messaging (customer and staff) — no routes; notification links dead.
10. Lead conversion, contact attempts, enquiry export; saved traveller profiles (`travelers.*`).
11. Post-submission customer upload isn't slot-aware.

**WhatsApp**
12. No templates sent → notifications only within 24 h of the customer's last message; not shown in the inbox, not retried, not tracked.
13. WhatsApp settings toggles `notifications.whatsappEnabled` / `integrations.whatsappCloudEnabled` unused; `users.whatsappOptIn` not enforced; contacts never linked to users.
14. Inbox lacks internal notes, resolve/close and mark-read.
15. English only; media never stored.

**B2B**
16. Approval not gated on business documents; document verdicts not notified.
17. Partner dashboard volume/margin includes cancelled bookings; lifetime counters don't.
18. `partnerBookings.listMine` search is page-local; no partner filter on the CRM applications list.
19. All partner emails use the generic template.

---

## 10. Environment variables

| Var | Used for |
|---|---|
| `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | Convex |
| Clerk keys, `CLERK_WEBHOOK_SECRET` | auth + `/clerk-webhook` |
| `SEED_SUPER_ADMIN_EMAIL` | first super admin |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | orders + browser verify |
| `RAZORPAY_WEBHOOK_SECRET` | `/razorpay-webhook` (503 if unset) |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_REPLY_TO` | email |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | sending |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | webhook GET / POST |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | setup script |
| `WHATSAPP_BOT_ENABLED` | hard kill switch (`"true"`) |
| `WHATSAPP_DEMO_MODE`, `WHATSAPP_TEST_RECIPIENTS` | restrict all outbound to an allow-list — never on in production |
| `WHATSAPP_GRAPH_API_VERSION` | default `v21.0` |
| `WHATSAPP_TEMPLATE_HANDOFF_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE` | parsed, unused |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | website button |

See `.env.example` for the authoritative list.

---

## 11. File index

| Area | Files |
|---|---|
| Auth / roles | `convex/lib/auth.ts`, `convex/users.ts`, `lib/constants/roles.ts`, `middleware.ts`, `hooks/use-current-user.ts` |
| B2C booking | `app/(customer)/apply/**`, `convex/applications.ts`, `convex/applicants.ts`, `components/application/applicant-form.tsx` |
| Documents | `convex/documents.ts`, `convex/documentRequests.ts`, `lib/constants/documents.ts`, `hooks/use-document-upload.ts` |
| Payments | `convex/payments.ts`, `convex/payments_node.ts`, `lib/helpers/pricing.ts`, `lib/payments/razorpay.ts`, `app/(customer)/checkout/**` |
| Statuses | `lib/constants/statuses.ts`, `components/shared/status-badge.tsx`, `components/shared/status-timeline.tsx` |
| B2B | `convex/partners.ts`, `convex/partnerBookings.ts`, `convex/partnerPricing.ts`, `convex/partnerDocuments.ts`, `convex/lib/partners.ts`, `lib/helpers/partner-pricing.ts`, `lib/constants/partners.ts`, `app/partner/**`, `components/partner/**` |
| WhatsApp | `convex/http.ts`, `convex/whatsapp.ts`, `convex/whatsappAdmin.ts`, `convex/whatsappSend.ts`, `convex/lib/whatsappOutbound.ts`, `convex/lib/messaging.ts`, `lib/whatsapp/*`, `lib/notifications/whatsapp.ts`, `app/admin/whatsapp/**`, `components/admin/whatsapp/**`, `tools/*whatsapp*.mjs` |
| Notifications | `convex/notifications.ts`, `lib/constants/notifications.ts`, `lib/notifications/templates.ts` |
| Leads | `convex/enquiries.ts`, `convex/lib/enquiryCore.ts`, `app/admin/enquiries/**`, `components/marketing/enquiry-form.tsx` |
| Admin / crons / audit | `app/admin/**`, `convex/admin.ts`, `convex/crons.ts`, `convex/lib/audit.ts`, `convex/auditLogs.ts`, `convex/appSettings.ts` |
| Tests | `tests/partners.test.ts`, `tests/partner-margin.test.ts`, `tests/roles.test.ts`, `tests/whatsapp-*.test.ts` |
