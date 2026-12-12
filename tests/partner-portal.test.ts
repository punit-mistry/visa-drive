/**
 * B2B partner portal — customer management, saved travellers, locks, dashboard.
 *
 * Written, not yet run (development pass). What has to hold:
 *   • Partner A can never read or edit partner B's customers, saved
 *     travellers, credentials or bookings.
 *   • Editing a customer's email never rewrites a real signed-up account.
 *   • Saved travellers become applicants; re-applying does not duplicate.
 *   • Traveller edits are frozen once the appointment is confirmed.
 *   • A partner cannot confirm an appointment.
 *   • Registration works without GST / PAN / website.
 */
import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import {
  as,
  codeOf,
  drainScheduled,
  futureDate,
  makeApplication,
  makeCatalogue,
  makeUser,
  newTest,
  setAppointment,
  type CatalogueFixture,
  type T,
  type UserFixture,
} from "./harness";

interface PartnerFixture {
  partnerId: Id<"partners">;
  login: UserFixture;
}

const BUSINESS = {
  agencyName: "Horizon Travels",
  businessType: "travel_agency" as const,
  addressLine1: "Unit 4, Linking Road",
  city: "Mumbai",
  country: "India",
  contactPersonName: "Priya Shah",
  contactEmail: "priya@horizon.test",
  contactPhone: "9876543210",
};

async function makePartner(t: T): Promise<PartnerFixture> {
  const suffix = Math.random().toString(36).slice(2, 8);
  const login = await makeUser(t, { role: "partner" });
  const now = Date.now();
  const partnerId = await t.run((ctx) =>
    ctx.db.insert("partners", {
      partnerCode: `VDP-${suffix.toUpperCase()}`,
      userId: login.id,
      ...BUSINESS,
      agencyName: `Horizon ${suffix}`,
      contactEmail: login.email,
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

/** A partner customer backed by `user`, plus one booking placed for them. */
async function makeCustomerWithBooking(
  t: T,
  partner: PartnerFixture,
  catalogue: CatalogueFixture,
  opts: {
    user?: UserFixture;
    status?: Doc<"applications">["status"];
    isDraft?: boolean;
  } = {},
) {
  const user = opts.user ?? (await makeUser(t));
  const applicationId = await makeApplication(t, {
    owner: user,
    catalogue,
    status: opts.status ?? "draft",
    isDraft: opts.isDraft,
  });
  const now = Date.now();
  const partnerCustomerId = await t.run(async (ctx) => {
    await ctx.db.patch(applicationId, {
      partnerId: partner.partnerId,
      createdByPartnerUserId: partner.login.id,
    });
    return await ctx.db.insert("partnerCustomers", {
      partnerId: partner.partnerId,
      userId: user.id,
      fullName: "Rahul Mehta",
      email: user.email,
      bookingCount: 1,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
  });
  return { user, applicationId, partnerCustomerId };
}

const TRAVELLER = {
  firstName: "Asha",
  lastName: "Mehta",
  nationality: "India",
  passportNumber: "N1234567",
  passportIssueDate: Date.UTC(2020, 0, 1),
  passportExpiryDate: Date.UTC(2032, 0, 1),
  passportIssuingCountry: "India",
};

describe("partner isolation", () => {
  test("partner B cannot read or edit partner A's customer, travellers, credentials or booking", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const a = await makePartner(t);
    const b = await makePartner(t);
    const { partnerCustomerId, applicationId } = await makeCustomerWithBooking(
      t,
      a,
      cat,
    );
    const asA = as(t, a.login.clerkId);
    const asB = as(t, b.login.clerkId);

    const saved = await asA.mutation(api.partnerBookings.upsertCustomerTraveller, {
      partnerCustomerId,
      ...TRAVELLER,
    });

    expect(await asB.query(api.partnerBookings.myCustomer, { partnerCustomerId })).toBeNull();
    expect(await asB.query(api.partnerBookings.getMine, { applicationId })).toBeNull();

    expect(
      await codeOf(() =>
        asB.mutation(api.partnerBookings.updateCustomerProfile, {
          partnerCustomerId,
          fullName: "Hijacked",
          email: "x@example.test",
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() =>
        asB.query(api.partnerBookings.listCustomerTravellers, { partnerCustomerId }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() =>
        asB.mutation(api.partnerBookings.upsertCustomerTraveller, {
          partnerCustomerId,
          travelerId: saved.travelerId,
          ...TRAVELLER,
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() =>
        asB.mutation(api.partnerBookings.removeCustomerTraveller, {
          partnerCustomerId,
          travelerId: saved.travelerId,
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() =>
        asB.mutation(api.partnerBookings.applySavedTravellers, {
          applicationId,
          travelerIds: [saved.travelerId],
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() =>
        asB.query(api.appointmentCredentials.getSummary, {
          target: { kind: "partnerCustomer", partnerCustomerId },
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() =>
        asB.query(api.partnerBookings.listCustomerDocuments, { partnerCustomerId }),
      ),
    ).toBe("NOT_FOUND");

    await drainScheduled();
  });
});

describe("updateCustomerProfile", () => {
  test("a real signed-up user's account email is never rewritten", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const real = await makeUser(t); // real clerk id, not "pending:"
    const { partnerCustomerId } = await makeCustomerWithBooking(t, partner, cat, {
      user: real,
    });

    const result = await as(t, partner.login.clerkId).mutation(
      api.partnerBookings.updateCustomerProfile,
      {
        partnerCustomerId,
        fullName: "Rahul Mehta",
        email: "new.address@example.test",
        notes: "Prefers mornings",
      },
    );
    expect(result.changedFields).toContain("email");

    const row = await t.run((ctx) => ctx.db.get(partnerCustomerId));
    const user = await t.run((ctx) => ctx.db.get(real.id));
    expect(row?.email).toBe("new.address@example.test");
    expect(user?.email).toBe(real.email);
    await drainScheduled();
  });

  test("a pending placeholder used only by this customer follows the new email", async () => {
    const t = newTest();
    const partner = await makePartner(t);
    const now = Date.now();
    const userId = await t.run((ctx) =>
      ctx.db.insert("users", {
        clerkId: "pending:old@example.test",
        email: "old@example.test",
        fullName: "Old Name",
        role: "customer",
        status: "active",
        emailVerified: false,
        applicationCount: 0,
        createdAt: now,
      }),
    );
    const partnerCustomerId = await t.run((ctx) =>
      ctx.db.insert("partnerCustomers", {
        partnerId: partner.partnerId,
        userId,
        fullName: "Old Name",
        email: "old@example.test",
        bookingCount: 0,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      }),
    );

    await as(t, partner.login.clerkId).mutation(
      api.partnerBookings.updateCustomerProfile,
      { partnerCustomerId, fullName: "New Name", email: "new@example.test" },
    );

    const user = await t.run((ctx) => ctx.db.get(userId));
    expect(user?.email).toBe("new@example.test");
    expect(user?.clerkId).toBe("pending:new@example.test");
    await drainScheduled();
  });
});

describe("saved travellers", () => {
  test("applying a saved traveller creates an applicant, and re-applying does not duplicate", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const { partnerCustomerId, applicationId } = await makeCustomerWithBooking(
      t,
      partner,
      cat,
    );
    const asP = as(t, partner.login.clerkId);

    const { travelerId } = await asP.mutation(
      api.partnerBookings.upsertCustomerTraveller,
      { partnerCustomerId, ...TRAVELLER, maritalStatus: "Married", occupation: "Teacher" },
    );

    await asP.mutation(api.partnerBookings.applySavedTravellers, {
      applicationId,
      travelerIds: [travelerId],
    });
    await asP.mutation(api.partnerBookings.applySavedTravellers, {
      applicationId,
      travelerIds: [travelerId],
    });

    const applicants = await t.run((ctx) =>
      ctx.db
        .query("applicants")
        .withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
        .collect(),
    );
    expect(applicants).toHaveLength(1);
    expect(applicants[0].firstName).toBe("Asha");
    expect(applicants[0].maritalStatus).toBe("Married");
    expect(applicants[0].isPrimary).toBe(true);
    await drainScheduled();
  });

  test("a partner-saved profile never shows in the customer's own book", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const real = await makeUser(t);
    const { partnerCustomerId } = await makeCustomerWithBooking(t, partner, cat, {
      user: real,
    });
    await as(t, partner.login.clerkId).mutation(
      api.partnerBookings.upsertCustomerTraveller,
      { partnerCustomerId, ...TRAVELLER },
    );

    const mine = await as(t, real.clerkId).query(api.travelers.listMine, {});
    expect(mine).toHaveLength(0);
    await drainScheduled();
  });

  test("applying is refused with BOOKING_LOCKED once the appointment is confirmed", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const { partnerCustomerId, applicationId } = await makeCustomerWithBooking(
      t,
      partner,
      cat,
      { status: "documents_pending", isDraft: false },
    );
    const asP = as(t, partner.login.clerkId);
    const { travelerId } = await asP.mutation(
      api.partnerBookings.upsertCustomerTraveller,
      { partnerCustomerId, ...TRAVELLER },
    );

    const date = futureDate(10);
    await setAppointment(t, applicationId, {
      preferredDates: [date],
      unavailableDates: [],
      status: "confirmed",
      confirmedDate: date,
      confirmedAt: Date.now(),
      version: 1,
      updatedAt: Date.now(),
    });

    expect(
      await codeOf(() =>
        asP.mutation(api.partnerBookings.applySavedTravellers, {
          applicationId,
          travelerIds: [travelerId],
        }),
      ),
    ).toBe("BOOKING_LOCKED");
    await drainScheduled();
  });
});

describe("customer email", () => {
  test("a partner cannot use their own (partner-role) email as the customer", async () => {
    const t = newTest();
    const partner = await makePartner(t);
    expect(
      await codeOf(() =>
        as(t, partner.login.clerkId).mutation(api.partnerBookings.upsertCustomer, {
          fullName: "Priya Shah",
          email: partner.login.email,
        }),
      ),
    ).toBe("VALIDATION");
  });
});

describe("saved travellers after submit", () => {
  test("a new profile is refused with NOT_EDITABLE; one already on the booking may be refreshed", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const { partnerCustomerId, applicationId } = await makeCustomerWithBooking(
      t,
      partner,
      cat,
    );
    const asP = as(t, partner.login.clerkId);
    const first = await asP.mutation(api.partnerBookings.upsertCustomerTraveller, {
      partnerCustomerId,
      ...TRAVELLER,
    });
    const second = await asP.mutation(api.partnerBookings.upsertCustomerTraveller, {
      partnerCustomerId,
      ...TRAVELLER,
      firstName: "Ravi",
      passportNumber: "N7654321",
    });
    await asP.mutation(api.partnerBookings.applySavedTravellers, {
      applicationId,
      travelerIds: [first.travelerId],
    });
    await t.run((ctx) =>
      ctx.db.patch(applicationId, { status: "submitted", isDraft: false }),
    );

    expect(
      await codeOf(() =>
        asP.mutation(api.partnerBookings.applySavedTravellers, {
          applicationId,
          travelerIds: [second.travelerId],
        }),
      ),
    ).toBe("NOT_EDITABLE");
    await asP.mutation(api.partnerBookings.applySavedTravellers, {
      applicationId,
      travelerIds: [first.travelerId],
    });

    const applicants = await t.run((ctx) =>
      ctx.db
        .query("applicants")
        .withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
        .collect(),
    );
    expect(applicants).toHaveLength(1);
    await drainScheduled();
  });
});

describe("partner cannot act as the office", () => {
  test("confirmAppointment is refused for a partner", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const { applicationId } = await makeCustomerWithBooking(t, partner, cat, {
      status: "submitted",
      isDraft: false,
    });
    await setAppointment(t, applicationId, {
      preferredDates: [futureDate(10)],
      unavailableDates: [],
      status: "awaiting_confirmation",
      version: 0,
      updatedAt: Date.now(),
    });

    const code = await codeOf(() =>
      as(t, partner.login.clerkId).mutation(api.appointments.confirmAppointment, {
        applicationId,
        date: futureDate(10),
      }),
    );
    expect(code).toBe("FORBIDDEN");
    await drainScheduled();
  });
});

describe("partner dashboard", () => {
  test("counts customers, bookings, appointments and payments; ignores drafts and cancelled", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);

    const awaitingBooking = await makeCustomerWithBooking(t, partner, cat, {
      status: "submitted",
      isDraft: false,
    });
    await setAppointment(t, awaitingBooking.applicationId, {
      preferredDates: [futureDate(10)],
      unavailableDates: [],
      status: "awaiting_confirmation",
      version: 0,
      updatedAt: Date.now(),
    });

    const confirmedBooking = await makeCustomerWithBooking(t, partner, cat, {
      status: "submitted",
      isDraft: false,
    });
    const date = futureDate(12);
    await setAppointment(t, confirmedBooking.applicationId, {
      preferredDates: [date],
      unavailableDates: [],
      status: "confirmed",
      confirmedDate: date,
      confirmedAt: Date.now(),
      version: 1,
      updatedAt: Date.now(),
    });

    await makeCustomerWithBooking(t, partner, cat, { status: "draft" });
    await makeCustomerWithBooking(t, partner, cat, {
      status: "cancelled",
      isDraft: false,
    });

    const summary = await as(t, partner.login.clerkId).query(
      api.partners.myDashboard,
      {},
    );

    expect(summary.kpis.totalCustomers).toBe(4);
    expect(summary.kpis.totalBookings).toBe(2); // no draft, no cancelled
    expect(summary.kpis.appointmentsAwaiting).toBe(1);
    expect(summary.kpis.appointmentsConfirmed).toBe(1);
    expect(summary.kpis.draftCount).toBe(1);
    expect(summary.recentCustomers.length).toBeGreaterThan(0);
    await drainScheduled();
  });
});

describe("registration", () => {
  test("works without GST, PAN or website", async () => {
    const t = newTest();
    const applicant = await makeUser(t);

    const result = await as(t, applicant.clerkId).mutation(
      api.partners.register,
      BUSINESS,
    );
    expect(result.status).toBe("pending");

    const partner = await t.run((ctx) =>
      ctx.db
        .query("partners")
        .withIndex("by_userId", (q) => q.eq("userId", applicant.id))
        .unique(),
    );
    expect(partner?.gstNumber).toBeUndefined();
    expect(partner?.panNumber).toBeUndefined();
    expect(partner?.website).toBeUndefined();
    await drainScheduled();
  });

  test("a profile save does not blank a stored GST number", async () => {
    const t = newTest();
    const partner = await makePartner(t);
    await t.run((ctx) =>
      ctx.db.patch(partner.partnerId, { gstNumber: "27AAAAA0000A1Z5" }),
    );

    const before = await t.run((ctx) => ctx.db.get(partner.partnerId));
    await as(t, partner.login.clerkId).mutation(api.partners.updateMyProfile, {
      ...BUSINESS,
      agencyName: before!.agencyName,
      contactPhone: "9123456789",
    });

    const row = await t.run((ctx) => ctx.db.get(partner.partnerId));
    expect(row?.gstNumber).toBe("27AAAAA0000A1Z5");
    expect(row?.status).toBe("approved");
    await drainScheduled();
  });
});
