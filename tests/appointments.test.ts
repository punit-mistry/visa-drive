/**
 * Appointment-first booking: preferences at submit, staff confirm a date,
 * payment opens afterwards.
 *
 * The things worth pushing on are the money gate (no checkout before the
 * appointment is confirmed, none for a stranger, and the charge is the figure
 * frozen at submit), who may move the appointment (never the applicant side
 * once it is confirmed), and that a reschedule is a new event rather than a
 * deduped repeat of the confirmation.
 */
import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import {
  addPreferredDate,
  as,
  codeOf,
  drainScheduled,
  errorCode,
  futureDate,
  makeApplication,
  makeCatalogue,
  makeUser,
  newTest,
  setAppointment,
  type CatalogueFixture,
  type T,
  type UserFixture,
  seededApplicantId,
} from "./harness";

type Appointment = NonNullable<Doc<"applications">["appointment"]>;

const DAY = 24 * 60 * 60 * 1000;

function awaiting(preferred: number[] = [futureDate(10)]): Appointment {
  return {
    preferredDates: preferred,
    unavailableDates: [],
    status: "awaiting_confirmation",
    version: 0,
    updatedAt: Date.now(),
  };
}

function confirmed(date: number, version = 1): Appointment {
  return {
    preferredDates: [date],
    unavailableDates: [],
    status: "confirmed",
    confirmedDate: date,
    confirmedAt: Date.now(),
    version,
    updatedAt: Date.now(),
  };
}

async function makePartner(t: T): Promise<{ partnerId: Id<"partners">; login: UserFixture }> {
  const suffix = Math.random().toString(36).slice(2, 8);
  const login = await makeUser(t, { role: "partner" });
  const now = Date.now();
  const partnerId = await t.run((ctx) =>
    ctx.db.insert("partners", {
      partnerCode: `VDP-${suffix.toUpperCase()}`,
      userId: login.id,
      agencyName: `Agency ${suffix}`,
      businessType: "travel_agency",
      addressLine1: "Unit 4",
      city: "Mumbai",
      country: "India",
      contactPersonName: "Priya Shah",
      contactEmail: login.email,
      contactPhone: "9876543210",
      status: "approved",
      defaultMarkupPercent: 0,
      bookingCount: 0,
      customerCount: 0,
      grossVolume: 0,
      grossMargin: 0,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    }),
  );
  return { partnerId, login };
}

async function placeFor(
  t: T,
  partnerId: Id<"partners">,
  partnerUserId: Id<"users">,
  applicationId: Id<"applications">,
) {
  await t.run((ctx) =>
    ctx.db.patch(applicationId, { partnerId, createdByPartnerUserId: partnerUserId }),
  );
}

async function setup(opts: { appointment?: Appointment | null } = {}) {
  const t = newTest();
  const customer = await makeUser(t);
  const agent = await makeUser(t, { role: "visa_agent" });
  const cat: CatalogueFixture = await makeCatalogue(t);
  const applicationId = await makeApplication(t, {
    owner: customer,
    catalogue: cat,
    status: "submitted",
  });
  if (opts.appointment !== null) {
    await setAppointment(t, applicationId, opts.appointment ?? awaiting());
  }
  return { t, customer, agent, cat, applicationId };
}

/* -------------------------------------------------------------------------- */
/*                                 preferences                                */
/* -------------------------------------------------------------------------- */

describe("appointment preferences", () => {
  test("a draft saves sorted, de-duplicated preferences and creates the appointment", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });

    const result = await as(t, customer.clerkId).mutation(
      api.appointments.setAppointmentPreferences,
      {
        applicationId,
        preferredDates: [futureDate(20), futureDate(10), futureDate(10)],
        unavailableDates: [futureDate(12)],
      },
    );

    expect(result.preferredDates).toEqual([futureDate(10), futureDate(20)]);
    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.appointment?.status).toBe("awaiting_confirmation");
    expect(row?.appointment?.version).toBe(0);
  });

  test("a date cannot be both preferred and unavailable", async () => {
    const { t, customer, applicationId } = await setup();
    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.appointments.setAppointmentPreferences, {
          applicationId,
          preferredDates: [futureDate(10)],
          unavailableDates: [futureDate(10)],
        }),
      ),
    ).toBe("DATE_CONFLICT");
  });

  test("today and past dates are refused", async () => {
    const { t, customer, applicationId } = await setup();
    const signedIn = as(t, customer.clerkId);

    for (const bad of [Date.now(), Date.now() - 3 * DAY]) {
      expect(
        await codeOf(() =>
          signedIn.mutation(api.appointments.setAppointmentPreferences, {
            applicationId,
            preferredDates: [bad],
            unavailableDates: [],
          }),
        ),
      ).toBe("DATE_IN_PAST");
    }
  });

  test("at least one preferred date, and a rejection answer needs a note", async () => {
    const { t, customer, applicationId } = await setup();
    const signedIn = as(t, customer.clerkId);

    expect(
      await codeOf(() =>
        signedIn.mutation(api.appointments.setAppointmentPreferences, {
          applicationId,
          preferredDates: [],
          unavailableDates: [],
        }),
      ),
    ).toBe("NO_PREFERRED_DATES");

    expect(
      await codeOf(() =>
        signedIn.mutation(api.appointments.setAppointmentPreferences, {
          applicationId,
          preferredDates: [futureDate(10)],
          unavailableDates: [],
          hasPreviousVisaRejection: true,
          previousVisaRejectionNote: "no",
        }),
      ),
    ).toBe("REJECTION_NOTE_REQUIRED");
  });

  test("a stranger and a staff member cannot use the applicant mutation", async () => {
    const { t, agent, applicationId } = await setup();
    const stranger = await makeUser(t);
    const args = {
      applicationId,
      preferredDates: [futureDate(10)],
      unavailableDates: [],
    };

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).mutation(api.appointments.setAppointmentPreferences, args),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() =>
        as(t, agent.clerkId).mutation(api.appointments.setAppointmentPreferences, args),
      ),
    ).toBe("FORBIDDEN");
  });

  test("once confirmed the applicant is locked out; staff can still edit", async () => {
    const { t, customer, agent, applicationId } = await setup({
      appointment: confirmed(futureDate(10)),
    });
    const args = {
      applicationId,
      preferredDates: [futureDate(15)],
      unavailableDates: [],
    };

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.appointments.setAppointmentPreferences, args),
      ),
    ).toBe("APPOINTMENT_LOCKED");

    await as(t, agent.clerkId).mutation(
      api.appointments.updateAppointmentPreferencesAsStaff,
      args,
    );
    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.appointment?.preferredDates).toEqual([futureDate(15)]);
    expect(row?.appointment?.status).toBe("confirmed");
    await drainScheduled();
  });
});

/* -------------------------------------------------------------------------- */
/*                                   submit                                   */
/* -------------------------------------------------------------------------- */

describe("submitting with an appointment", () => {
  async function draftReady() {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const signedIn = as(t, customer.clerkId);
    const { applicationId } = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    await signedIn.mutation(api.applicants.upsert, {
      applicationId,
      applicantId: await seededApplicantId(t, applicationId),
      data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
    });
    return { t, signedIn, applicationId, cat };
  }

  test("submit is refused without a preferred date", async () => {
    const { t, signedIn, applicationId } = await draftReady();

    const error = await signedIn
      .mutation(api.applications.submit, { applicationId, acceptTerms: true })
      .then(
        () => null,
        (thrown: unknown) => thrown,
      );
    expect(error).not.toBeNull();
    expect(errorCode(error)).toBe("INCOMPLETE_APPLICATION");
    expect(JSON.stringify(error)).toContain("Choose at least one preferred appointment date");
    expect((await t.run((ctx) => ctx.db.get(applicationId)))?.status).toBe("draft");
  });

  test("submit asks for no payment and leaves the appointment awaiting", async () => {
    const { t, signedIn, applicationId } = await draftReady();
    await addPreferredDate(signedIn, applicationId);

    const result = await signedIn.mutation(api.applications.submit, {
      applicationId,
      acceptTerms: true,
    });

    expect(result.requiresPayment).toBe(false);
    expect(result.awaitingAppointment).toBe(true);
    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.appointment?.status).toBe("awaiting_confirmation");
    await drainScheduled();
  });

  test("a product hidden since the draft was started cannot be submitted", async () => {
    const { t, signedIn, applicationId, cat } = await draftReady();
    await addPreferredDate(signedIn, applicationId);
    await t.run((ctx) => ctx.db.patch(cat.productId, { isPublished: false }));

    expect(
      await codeOf(() =>
        signedIn.mutation(api.applications.submit, { applicationId, acceptTerms: true }),
      ),
    ).toBe("PRODUCT_UNAVAILABLE");
  });
});

/* -------------------------------------------------------------------------- */
/*                               staff controls                               */
/* -------------------------------------------------------------------------- */

describe("confirming, rescheduling and cancelling", () => {
  test("a customer and a partner cannot confirm an appointment", async () => {
    const { t, customer, applicationId } = await setup();
    const partner = await makePartner(t);
    await placeFor(t, partner.partnerId, partner.login.id, applicationId);

    for (const who of [customer, partner.login]) {
      expect(
        await codeOf(() =>
          as(t, who.clerkId).mutation(api.appointments.confirmAppointment, {
            applicationId,
            date: futureDate(10),
          }),
        ),
      ).toBe("FORBIDDEN");
    }
    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.appointment?.status).toBe("awaiting_confirmation");
  });

  test("staff confirm: status unchanged, history written, version bumped", async () => {
    const { t, agent, applicationId } = await setup();

    const result = await as(t, agent.clerkId).mutation(api.appointments.confirmAppointment, {
      applicationId,
      date: futureDate(11), // outside the preferred list is allowed
      note: "Slot released this morning",
    });
    expect(result.version).toBe(1);
    expect(result.paymentRequested).toBe(true);

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.status).toBe("submitted"); // application status untouched
    expect(row?.appointment?.status).toBe("confirmed");
    expect(row?.appointment?.confirmedDate).toBe(futureDate(11));
    expect(row?.appointment?.confirmedBy).toBe(agent.id);

    const history = await t.run((ctx) =>
      ctx.db
        .query("statusHistory")
        .withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
        .collect(),
    );
    expect(
      history.some((h) => h.visibleToCustomer && h.note?.startsWith("Appointment confirmed")),
    ).toBe(true);

    const audit = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(audit.some((a) => a.action === "appointment.confirmed")).toBe(true);
    await drainScheduled();
  });

  test("a date the customer marked unavailable cannot be confirmed", async () => {
    const { t, agent, applicationId } = await setup({
      appointment: { ...awaiting(), unavailableDates: [futureDate(12)] },
    });
    expect(
      await codeOf(() =>
        as(t, agent.clerkId).mutation(api.appointments.confirmAppointment, {
          applicationId,
          date: futureDate(12),
        }),
      ),
    ).toBe("DATE_UNAVAILABLE");
  });

  test("a draft cannot be confirmed", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const agent = await makeUser(t, { role: "visa_agent" });
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });
    expect(
      await codeOf(() =>
        as(t, agent.clerkId).mutation(api.appointments.confirmAppointment, {
          applicationId,
          date: futureDate(10),
        }),
      ),
    ).toBe("APPOINTMENT_NOT_ALLOWED");
  });

  test("a reschedule bumps the version and notifies again — dedupe does not swallow it", async () => {
    const { t, agent, applicationId } = await setup();
    const signedIn = as(t, agent.clerkId);

    await signedIn.mutation(api.appointments.confirmAppointment, {
      applicationId,
      date: futureDate(10),
    });

    expect(
      await codeOf(() =>
        signedIn.mutation(api.appointments.rescheduleAppointment, {
          applicationId,
          date: futureDate(10),
          reason: "Same day",
        }),
      ),
    ).toBe("DATE_UNCHANGED");
    expect(
      await codeOf(() =>
        signedIn.mutation(api.appointments.rescheduleAppointment, {
          applicationId,
          date: futureDate(14),
          reason: "   ",
        }),
      ),
    ).toBe("REASON_REQUIRED");

    const moved = await signedIn.mutation(api.appointments.rescheduleAppointment, {
      applicationId,
      date: futureDate(14),
      reason: "Embassy closed that day",
    });
    expect(moved.version).toBe(2);

    await drainScheduled();
    const notes = await t.run((ctx) => ctx.db.query("notifications").collect());
    const keys = notes.map((n) => n.dedupeKey);
    expect(keys).toContain(`appt:${applicationId}:confirmed:1`);
    expect(keys).toContain(`appt:${applicationId}:rescheduled:2`);
    expect(notes.filter((n) => n.type === "appointment.rescheduled")).toHaveLength(1);
  });

  test("cancelling the appointment does not cancel the application", async () => {
    const { t, agent, applicationId } = await setup({
      appointment: confirmed(futureDate(10)),
    });

    await as(t, agent.clerkId).mutation(api.appointments.cancelAppointment, {
      applicationId,
      reason: "Customer unreachable",
    });

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.status).toBe("submitted");
    expect(row?.appointment?.status).toBe("cancelled");
    expect(row?.appointment?.version).toBe(2);
    await drainScheduled();
  });

  test("the internal staff note never reaches the customer or the partner", async () => {
    const { t, customer, agent, applicationId } = await setup();
    const partner = await makePartner(t);
    await placeFor(t, partner.partnerId, partner.login.id, applicationId);

    await as(t, agent.clerkId).mutation(api.appointments.setAppointmentStaffNote, {
      applicationId,
      note: "Customer is difficult",
    });

    const asCustomer = await as(t, customer.clerkId).query(api.applications.getMine, {
      applicationId,
    });
    expect(asCustomer.application.appointment?.staffNote).toBeUndefined();

    const asPartner = await as(t, partner.login.clerkId).query(
      api.partnerBookings.getMine,
      { applicationId },
    );
    expect(asPartner?.application.appointment?.staffNote).toBeUndefined();

    const asStaff = await as(t, agent.clerkId).query(api.applications.getMine, {
      applicationId,
    });
    expect(asStaff.application.appointment?.staffNote).toBe("Customer is difficult");
  });

  test("booking details lock for the customer once confirmed; staff can still correct", async () => {
    const { t, customer, agent, applicationId } = await setup({
      appointment: confirmed(futureDate(10)),
    });

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.applicants.upsert, {
          applicationId,
          data: { firstName: "Late", lastName: "Edit" },
        }),
      ),
    ).toBe("BOOKING_LOCKED");

    await as(t, agent.clerkId).mutation(api.applicants.upsert, {
      applicationId,
      data: { firstName: "Corrected", lastName: "Name" },
    });
  });
});

/* -------------------------------------------------------------------------- */
/*                                   payment                                  */
/* -------------------------------------------------------------------------- */

describe("payment after confirmation", () => {
  test("checkout is refused until the appointment is confirmed", async () => {
    const { t, customer, applicationId } = await setup();

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(internal.payments.prepareOrderInternal, {
          applicationId,
        }),
      ),
    ).toBe("APPOINTMENT_NOT_CONFIRMED");
  });

  test("checkout opens once confirmed, and paymentAvailable follows", async () => {
    const { t, customer, agent, applicationId } = await setup();
    const signedIn = as(t, customer.clerkId);

    expect(
      (await signedIn.query(api.applications.getMine, { applicationId })).paymentAvailable,
    ).toBe(false);

    await as(t, agent.clerkId).mutation(api.appointments.confirmAppointment, {
      applicationId,
      date: futureDate(10),
    });

    expect(
      (await signedIn.query(api.applications.getMine, { applicationId })).paymentAvailable,
    ).toBe(true);
    const order = await signedIn.mutation(internal.payments.prepareOrderInternal, {
      applicationId,
    });
    expect(order.amount).toBeGreaterThan(0);
    await drainScheduled();
  });

  test("a legacy booking with no appointment record is still payable", async () => {
    const { t, customer, applicationId } = await setup({ appointment: null });

    const order = await as(t, customer.clerkId).mutation(
      internal.payments.prepareOrderInternal,
      { applicationId },
    );
    expect(order.amount).toBeGreaterThan(0);
    expect(
      (await as(t, customer.clerkId).query(api.applications.getMine, { applicationId }))
        .paymentAvailable,
    ).toBe(true);
  });

  test("the charge is the total frozen at submit, even after a catalogue price change", async () => {
    const { t, customer, cat, applicationId } = await setup({
      appointment: confirmed(futureDate(10)),
    });
    const frozen = (await t.run((ctx) => ctx.db.get(applicationId)))!.pricing.total;

    await t.run((ctx) => ctx.db.patch(cat.productId, { serviceFee: 9_000_000 }));

    const order = await as(t, customer.clerkId).mutation(
      internal.payments.prepareOrderInternal,
      { applicationId },
    );
    expect(order.amount).toBe(frozen);
    expect((await t.run((ctx) => ctx.db.get(applicationId)))?.pricing.total).toBe(frozen);
  });

  test("the placing partner can start checkout; another partner and staff cannot", async () => {
    const { t, agent, applicationId } = await setup({
      appointment: confirmed(futureDate(10)),
    });
    const placing = await makePartner(t);
    const other = await makePartner(t);
    await placeFor(t, placing.partnerId, placing.login.id, applicationId);

    const order = await as(t, placing.login.clerkId).mutation(
      internal.payments.prepareOrderInternal,
      { applicationId },
    );
    expect(order.amount).toBeGreaterThan(0);

    expect(
      await codeOf(() =>
        as(t, other.login.clerkId).mutation(internal.payments.prepareOrderInternal, {
          applicationId,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() =>
        as(t, agent.clerkId).mutation(internal.payments.prepareOrderInternal, {
          applicationId,
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("a failed attempt does not block a new order", async () => {
    const { t, customer, applicationId } = await setup({
      appointment: confirmed(futureDate(10)),
    });
    const total = (await t.run((ctx) => ctx.db.get(applicationId)))!.pricing.total;
    await t.run(async (ctx) => {
      await ctx.db.insert("payments", {
        applicationId,
        userId: customer.id,
        receiptNumber: "RCPT-FAILED-1",
        amount: total,
        currency: "INR",
        mode: "razorpay",
        status: "failed",
        refundedAmount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await ctx.db.patch(applicationId, { paymentStatus: "failed" });
    });

    const order = await as(t, customer.clerkId).mutation(
      internal.payments.prepareOrderInternal,
      { applicationId },
    );
    expect(order.amount).toBe(total);
    expect(order.receiptNumber).not.toBe("RCPT-FAILED-1");
  });

  test("confirming sends the payment request once; a re-send is a staff action", async () => {
    const { t, customer, agent, applicationId } = await setup();
    const signedIn = as(t, agent.clerkId);

    await signedIn.mutation(api.appointments.confirmAppointment, {
      applicationId,
      date: futureDate(10),
    });
    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.payments.sendPaymentRequest, { applicationId }),
      ),
    ).toBe("FORBIDDEN");
    const resent = await signedIn.mutation(api.payments.sendPaymentRequest, { applicationId });
    expect(resent.sent).toBe(true);

    await drainScheduled();
    const keys = (await t.run((ctx) => ctx.db.query("notifications").collect())).map(
      (n) => n.dedupeKey,
    );
    expect(keys).toContain(`payment:${applicationId}:requested:1`);
    expect(keys.some((k) => k.startsWith(`payment:${applicationId}:requested:resend:`))).toBe(true);
  });
});
