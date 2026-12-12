/**
 * The booking wizard: creating a draft, editing it, and submitting it.
 *
 * "Editing an appointment" in this product means editing the draft booking —
 * travel dates, traveller count, traveller details — before it is submitted,
 * and asking staff afterwards. So these tests push on three things: ownership
 * (only the customer who owns a draft may touch it), the allow-list (no client
 * can reach `status`, `pricing`, `paymentStatus` or `userId` through the
 * autosave), and the lock (an application in processing stops accepting
 * customer edits).
 */
import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { NOTIFICATION_TYPES } from "../lib/constants/notifications";
import {
  addPreferredDate,
  as,
  codeOf,
  drainScheduled,
  futureDate,
  makeApplication,
  makeCatalogue,
  makeUser,
  newTest,
  seededApplicantId,
} from "./harness";

describe("starting a booking", () => {
  test("a draft is created with a server-computed price", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t, {
      governmentFee: 500_000,
      serviceFee: 250_000,
      taxPercent: 18,
    });

    const { applicationId, reused } = await as(t, customer.clerkId).mutation(
      api.applications.createDraft,
      { visaProductId: cat.productId },
    );
    expect(reused).toBe(false);

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.status).toBe("draft");
    expect(row?.isDraft).toBe(true);
    expect(row?.userId).toBe(customer.id);
    // 500000 + 250000 = 750000, +18% = 885000 paise. Integers throughout.
    expect(row?.pricing.subtotal).toBe(750_000);
    expect(row?.pricing.total).toBe(885_000);
    expect(Number.isInteger(row!.pricing.total)).toBe(true);
  });

  test("clicking Apply five times yields one draft, not five", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const signedIn = as(t, customer.clerkId);

    const first = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    for (let i = 0; i < 4; i += 1) {
      const again = await signedIn.mutation(api.applications.createDraft, {
        visaProductId: cat.productId,
      });
      expect(again.applicationId).toBe(first.applicationId);
      expect(again.reused).toBe(true);
    }

    const drafts = await signedIn.query(api.applications.listMyDrafts, {});
    expect(drafts).toHaveLength(1);
  });

  test("an unpublished product cannot be booked", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t, { published: false });

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.applications.createDraft, {
          visaProductId: cat.productId,
        }),
      ),
    ).toBe("PRODUCT_UNAVAILABLE");
  });

  test("a signed-out visitor cannot start a booking", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    expect(
      await codeOf(() =>
        t.mutation(api.applications.createDraft, { visaProductId: cat.productId }),
      ),
    ).toBe("UNAUTHENTICATED");
  });

  test("traveller count is clamped server-side", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const signedIn = as(t, customer.clerkId);

    const huge = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
      travellerCount: 9999,
    });
    expect((await t.run((ctx) => ctx.db.get(huge.applicationId)))?.travellerCount).toBe(20);

    const other = await makeCatalogue(t);
    const negative = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: other.productId,
      travellerCount: -5,
    });
    expect(
      (await t.run((ctx) => ctx.db.get(negative.applicationId)))?.travellerCount,
    ).toBe(1);
  });
});

describe("editing a draft", () => {
  test("the owner can autosave travel details", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });

    const arrival = Date.UTC(2026, 11, 1);
    const departure = Date.UTC(2026, 11, 14);
    await as(t, customer.clerkId).mutation(api.applications.saveDraftStep, {
      applicationId,
      step: 3,
      patch: {
        departureCountry: "IN",
        travelPurpose: "Holiday",
        intendedArrivalDate: arrival,
        intendedDepartureDate: departure,
        termsAccepted: true,
      },
    });

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.intendedArrivalDate).toBe(arrival);
    expect(row?.intendedDepartureDate).toBe(departure);
    expect(row?.currentStep).toBe(3);
    expect(row?.termsAcceptedAt).toBeTypeOf("number");
  });

  test("another customer cannot edit someone else's draft", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "draft",
    });

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).mutation(api.applications.saveDraftStep, {
          applicationId,
          patch: { travelPurpose: "Hijacked" },
        }),
      ),
    ).toBe("FORBIDDEN");

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).query(api.applications.getDraft, { applicationId }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("even an admin cannot type into a customer's half-finished wizard", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const admin = await makeUser(t, { role: "admin" });
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "draft",
    });

    expect(
      await codeOf(() =>
        as(t, admin.clerkId).mutation(api.applications.saveDraftStep, {
          applicationId,
          patch: { travelPurpose: "Edited by staff" },
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("the autosave patch cannot reach status, pricing, paymentStatus or userId", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const attacker = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });
    const signedIn = as(t, customer.clerkId);

    for (const patch of [
      { status: "approved" },
      { paymentStatus: "paid" },
      { isDraft: false },
      { userId: attacker.id },
      { pricing: { currency: "INR", governmentFee: 0, serviceFee: 0, additionalCharges: 0, taxPercent: 0, taxAmount: 0, discountAmount: 0, travellerCount: 1, subtotal: 0, total: 0 } },
      { referenceId: "VD-FAKE-0001" },
    ]) {
      await expect(
        signedIn.mutation(api.applications.saveDraftStep, {
          applicationId,
          // @ts-expect-error — each of these must be rejected by the validator.
          patch,
        }),
      ).rejects.toThrow();
    }

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.status).toBe("draft");
    expect(row?.paymentStatus).toBe("unpaid");
    expect(row?.userId).toBe(customer.id);
    expect(row?.pricing.total).toBeGreaterThan(0);
  });

  test("changing the traveller count re-prices from the catalogue, not the client", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t, {
      governmentFee: 500_000,
      serviceFee: 250_000,
      taxPercent: 18,
    });
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });

    await as(t, customer.clerkId).mutation(api.applications.saveDraftStep, {
      applicationId,
      patch: { travellerCount: 3 },
    });

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.travellerCount).toBe(3);
    expect(row?.pricing.subtotal).toBe(2_250_000);
    expect(row?.pricing.total).toBe(2_655_000);
  });

  test("a catalogue price cut while the draft is open is picked up, not frozen early", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t, { governmentFee: 500_000, serviceFee: 250_000 });
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });

    await t.run((ctx) => ctx.db.patch(cat.productId, { serviceFee: 100_000 }));
    await as(t, customer.clerkId).mutation(api.applications.saveDraftStep, {
      applicationId,
      patch: { travellerCount: 2 },
    });

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.pricing.subtotal).toBe(1_200_000);
  });

  test("a submitted application is no longer autosaveable", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "submitted",
    });

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.applications.saveDraftStep, {
          applicationId,
          patch: { travelPurpose: "Too late" },
        }),
      ),
    ).toBe("NOT_A_DRAFT");
  });
});

describe("editing travellers on a booking", () => {
  test("a traveller added by the owner is stamped with the application's owner", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });

    const { applicantId } = await as(t, customer.clerkId).mutation(
      api.applicants.upsert,
      {
        applicationId,
        data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
      },
    );

    const applicant = await t.run((ctx) => ctx.db.get(applicantId));
    expect(applicant?.userId).toBe(customer.id);
    expect(applicant?.isPrimary).toBe(true);
  });

  test("a stranger cannot add or read travellers on someone else's booking", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, { owner, catalogue: cat });

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).mutation(api.applicants.upsert, {
          applicationId,
          data: { firstName: "Mal", lastName: "Icious" },
        }),
      ),
    ).toBe("FORBIDDEN");

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).query(api.applicants.listByApplication, {
          applicationId,
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("a traveller cannot be moved onto another application by id", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);

    const ownersApp = await makeApplication(t, { owner, catalogue: cat, status: "draft" });
    const strangersApp = await makeApplication(t, {
      owner: stranger,
      catalogue: cat,
      status: "draft",
    });

    const { applicantId } = await as(t, owner.clerkId).mutation(api.applicants.upsert, {
      applicationId: ownersApp,
      data: { firstName: "Asha", lastName: "Mehta" },
    });

    // The stranger owns `strangersApp`, so the access check passes — the
    // traveller id belonging to a different application must be what stops it.
    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).mutation(api.applicants.upsert, {
          applicationId: strangersApp,
          applicantId,
          data: { firstName: "Stolen", lastName: "Identity" },
        }),
      ),
    ).toBe("NOT_FOUND");

    const applicant = await t.run((ctx) => ctx.db.get(applicantId));
    expect(applicant?.firstName).toBe("Asha");
    expect(applicant?.applicationId).toBe(ownersApp);
  });

  test("a customer cannot edit travellers once the application is in processing", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "visa_processing",
    });

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.applicants.upsert, {
          applicationId,
          data: { firstName: "Late", lastName: "Change" },
        }),
      ),
    ).toBe("APPLICATION_LOCKED");
  });

  test("staff may still correct a traveller on a locked application", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const agent = await makeUser(t, { role: "visa_agent" });
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "visa_processing",
    });

    const { applicantId } = await as(t, agent.clerkId).mutation(api.applicants.upsert, {
      applicationId,
      data: { firstName: "Corrected", lastName: "Spelling" },
    });

    // Ownership is copied from the application, never from the staff caller.
    expect((await t.run((ctx) => ctx.db.get(applicantId)))?.userId).toBe(customer.id);
  });
});

describe("submitting", () => {
  test("an empty draft is refused with a structured list of problems", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).mutation(api.applications.submit, { applicationId }),
      ),
    ).toBe("INCOMPLETE_APPLICATION");

    expect((await t.run((ctx) => ctx.db.get(applicationId)))?.status).toBe("draft");
  });

  test("a complete draft submits, freezes its price and counts once", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t, {
      governmentFee: 500_000,
      serviceFee: 250_000,
      taxPercent: 18,
    });
    const signedIn = as(t, customer.clerkId);

    const { applicationId } = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    await signedIn.mutation(api.applicants.upsert, {
      applicationId,
      applicantId: await seededApplicantId(t, applicationId),
      data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
    });
    await addPreferredDate(signedIn, applicationId);

    const result = await signedIn.mutation(api.applications.submit, {
      applicationId,
      acceptTerms: true,
    });

    expect(result.status).toBe("submitted");
    expect(result.paymentStatus).toBe("unpaid");
    // Payment is requested after staff confirm the appointment, not at submit.
    expect(result.requiresPayment).toBe(false);
    expect(result.awaitingAppointment).toBe(true);
    expect(result.total).toBe(885_000);

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.isDraft).toBe(false);
    expect(row?.submittedAt).toBeTypeOf("number");
    expect((await t.run((ctx) => ctx.db.get(customer.id)))?.applicationCount).toBe(1);
  });

  test("a double-clicked submit does not book twice", async () => {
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
    await addPreferredDate(signedIn, applicationId);

    await signedIn.mutation(api.applications.submit, { applicationId, acceptTerms: true });
    await signedIn.mutation(api.applications.submit, { applicationId, acceptTerms: true });

    const history = await t.run((ctx) =>
      ctx.db
        .query("statusHistory")
        .withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
        .collect(),
    );
    expect(history.filter((h) => h.toStatus === "submitted")).toHaveLength(1);
    expect((await t.run((ctx) => ctx.db.get(customer.id)))?.applicationCount).toBe(1);
  });

  test("a free consultation submits owing nothing", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t, { paymentMode: "free_consultation" });
    const signedIn = as(t, customer.clerkId);

    const { applicationId } = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    await signedIn.mutation(api.applicants.upsert, {
      applicationId,
      applicantId: await seededApplicantId(t, applicationId),
      data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
    });
    await addPreferredDate(signedIn, applicationId);

    const result = await signedIn.mutation(api.applications.submit, {
      applicationId,
      acceptTerms: true,
    });
    expect(result.paymentStatus).toBe("not_required");
    expect(result.requiresPayment).toBe(false);
  });

  test("a stranger cannot submit someone else's draft", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "draft",
    });

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).mutation(api.applications.submit, { applicationId }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("the traveller count on the booking must match the travellers added", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const signedIn = as(t, customer.clerkId);

    const { applicationId } = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
      travellerCount: 3,
    });
    await signedIn.mutation(api.applicants.upsert, {
      applicationId,
      data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
    });
    await addPreferredDate(signedIn, applicationId);

    expect(
      await codeOf(() =>
        signedIn.mutation(api.applications.submit, { applicationId, acceptTerms: true }),
      ),
    ).toBe("INCOMPLETE_APPLICATION");
  });
});

describe("reading a booking back", () => {
  test("the owner can read their own by id and by reference", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      reference: "VD-2026-OWNED1",
    });
    const signedIn = as(t, customer.clerkId);

    expect((await signedIn.query(api.applications.getMine, { applicationId }))).toBeTruthy();
    expect(
      await signedIn.query(api.applications.getByReference, {
        referenceId: "VD-2026-OWNED1",
      }),
    ).toBeTruthy();
  });

  test("a guessed reference number leaks nothing to another customer", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);
    await makeApplication(t, {
      owner,
      catalogue: cat,
      reference: "VD-2026-GUESS1",
    });

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).query(api.applications.getByReference, {
          referenceId: "VD-2026-GUESS1",
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("listMine only ever returns the caller's own bookings", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);
    await makeApplication(t, { owner, catalogue: cat });
    await makeApplication(t, { owner: stranger, catalogue: cat });

    const page = await as(t, owner.clerkId).query(api.applications.listMine, {
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(page.page).toHaveLength(1);
    expect(page.page[0].userId).toBe(owner.id);
  });
});

describe("three-step wizard: submit first, documents and trip details after", () => {
  test("createDraft seeds the customer as primary traveller, once", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const signedIn = as(t, customer.clerkId);

    const first = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    const again = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    expect(again.applicationId).toBe(first.applicationId);

    const rows = await t.run((ctx) =>
      ctx.db
        .query("applicants")
        .withIndex("by_application_order", (q) =>
          q.eq("applicationId", first.applicationId),
        )
        .collect(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].isPrimary).toBe(true);
  });

  test("missing mandatory documents no longer block submit; status is documents_pending", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    await t.run((ctx) =>
      ctx.db.insert("visaRequirements", {
        visaProductId: cat.productId,
        documentKey: "passport_front",
        label: "Passport front",
        isMandatory: true,
        appliesTo: "all",
        allowedMimeTypes: [],
        maxSizeBytes: 0,
        displayOrder: 0,
        createdAt: Date.now(),
      }),
    );
    const signedIn = as(t, customer.clerkId);
    const { applicationId } = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    await signedIn.mutation(api.applicants.upsert, {
      applicationId,
      applicantId: await seededApplicantId(t, applicationId),
      data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
    });
    await addPreferredDate(signedIn, applicationId);

    const result = await signedIn.mutation(api.applications.submit, {
      applicationId,
      acceptTerms: true,
    });
    expect(result.status).toBe("documents_pending");
  });

  test("the owner can add trip details after submit; a stranger cannot", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "submitted",
    });
    const arrival = Date.UTC(2027, 0, 10);

    await as(t, owner.clerkId).mutation(api.applications.updateMyTripDetails, {
      applicationId,
      patch: { travelPurpose: "tourism", intendedArrivalDate: arrival },
    });
    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.travelPurpose).toBe("tourism");
    expect(row?.intendedArrivalDate).toBe(arrival);

    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).mutation(api.applications.updateMyTripDetails, {
          applicationId,
          patch: { travelPurpose: "hijack" },
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("a partner or staff cannot use updateMyTripDetails", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const staff = await makeUser(t, { role: "admin" });
    const cat = await makeCatalogue(t);
    const partner = await makePartnerFixture(t);
    const applicationId = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "submitted",
    });
    await t.run((ctx) =>
      ctx.db.patch(applicationId, { partnerId: partner.partnerId }),
    );

    for (const who of [partner.login, staff]) {
      expect(
        await codeOf(() =>
          as(t, who.clerkId).mutation(api.applications.updateMyTripDetails, {
            applicationId,
            patch: { travelPurpose: "x" },
          }),
        ),
      ).toBe("FORBIDDEN");
    }
  });

  test("trip details are refused outside submitted / documents_pending", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const cat = await makeCatalogue(t);
    const signedIn = as(t, owner.clerkId);
    const call = (applicationId: Id<"applications">) =>
      signedIn.mutation(api.applications.updateMyTripDetails, {
        applicationId,
        patch: { travelPurpose: "tourism" },
      });

    const inReview = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "under_review",
    });
    expect(await codeOf(() => call(inReview))).toBe("NOT_EDITABLE");

    const pending = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "documents_pending",
    });
    expect(await codeOf(() => call(pending))).toBeNull();
  });

  test("createDraft never reuses a partner draft, and the traveller cannot submit it", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartnerFixture(t);

    const traveller = await makeUser(t);
    const draft = {
      applicationId: await makeApplication(t, {
        owner: traveller,
        catalogue: cat,
        status: "draft",
      }),
    };
    await t.run((ctx) =>
      ctx.db.patch(draft.applicationId, { partnerId: partner.partnerId }),
    );

    const mine = await as(t, traveller.clerkId).mutation(
      api.applications.createDraft,
      { visaProductId: cat.productId },
    );
    expect(mine.applicationId).not.toBe(draft.applicationId);
    expect(mine.reused).toBe(false);

    expect(
      await codeOf(() =>
        as(t, traveller.clerkId).mutation(api.applications.submit, {
          applicationId: draft.applicationId,
          acceptTerms: true,
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("a partner submit on a product with mandatory documents lands in submitted", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartnerFixture(t);
    await t.run((ctx) =>
      ctx.db.insert("visaRequirements", {
        visaProductId: cat.productId,
        documentKey: "passport_front",
        label: "Passport front",
        isMandatory: true,
        appliesTo: "all",
        allowedMimeTypes: [],
        maxSizeBytes: 0,
        displayOrder: 0,
        createdAt: Date.now(),
      }),
    );
    const signedIn = as(t, partner.login.clerkId);
    const draft = await signedIn.mutation(api.partnerBookings.createDraft, {
      visaProductId: cat.productId,
      newCustomer: { fullName: "Rahul Mehta", email: "rahul@example.test" },
    });
    await signedIn.mutation(api.applicants.upsert, {
      applicationId: draft.applicationId,
      data: { firstName: "Rahul", lastName: "Mehta", isPrimary: true },
    });
    await t.run(async (ctx) => {
      const application = await ctx.db.get(draft.applicationId);
      const customer = await ctx.db
        .query("partnerCustomers")
        .withIndex("by_partner_user", (q) =>
          q.eq("partnerId", partner.partnerId).eq("userId", application!.userId),
        )
        .first();
      const now = Date.now();
      await ctx.db.insert("appointmentCredentials", {
        scope: "partnerCustomer",
        partnerId: partner.partnerId,
        partnerCustomerId: customer!._id,
        loginIdCipher: "v1:test:test",
        passwordCipher: "v1:test:test",
        securityQuestions: [1, 2, 3].map((n) => ({
          question: `Question ${n}`,
          answerCipher: "v1:test:test",
        })),
        loginIdHint: "ra•••@example.test",
        keyVersion: 1,
        createdAt: now,
        updatedAt: now,
        updatedByUserId: partner.login.id,
      });
    });
    await addPreferredDate(signedIn, draft.applicationId);

    const result = await signedIn.mutation(api.applications.submit, {
      applicationId: draft.applicationId,
      acceptTerms: true,
    });
    expect(result.status).toBe("submitted");
  });

  test("uploading the last mandatory document moves documents_pending to documents_submitted", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    await t.run((ctx) =>
      ctx.db.insert("visaRequirements", {
        visaProductId: cat.productId,
        documentKey: "passport_front",
        label: "Passport front",
        isMandatory: true,
        appliesTo: "all",
        allowedMimeTypes: ["application/pdf"],
        maxSizeBytes: 5_000_000,
        displayOrder: 0,
        createdAt: Date.now(),
      }),
    );
    const signedIn = as(t, customer.clerkId);
    const { applicationId } = await signedIn.mutation(api.applications.createDraft, {
      visaProductId: cat.productId,
    });
    const applicantId = await seededApplicantId(t, applicationId);
    await signedIn.mutation(api.applicants.upsert, {
      applicationId,
      applicantId,
      data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
    });
    await addPreferredDate(signedIn, applicationId);
    const submitted = await signedIn.mutation(api.applications.submit, {
      applicationId,
      acceptTerms: true,
    });
    expect(submitted.status).toBe("documents_pending");

    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob(["passport bytes"])),
    );
    await signedIn.mutation(api.documents.attach, {
      applicationId,
      applicantId,
      storageId,
      documentKey: "passport_front",
      fileName: "passport.pdf",
      mimeType: "application/pdf",
      size: 14,
    });

    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.status).toBe("documents_submitted");
  });
});

/** A minimal approved partner and its login, written straight to the database. */
async function makePartnerFixture(t: ReturnType<typeof newTest>) {
  const suffix = Math.random().toString(36).slice(2, 8);
  const login = await makeUser(t, {
    role: "partner",
    email: `partner.${suffix}@agency.test`,
    fullName: "Partner Login",
  });
  const now = Date.now();
  const partnerId = await t.run((ctx) =>
    ctx.db.insert("partners", {
      partnerCode: `VDP-${suffix.toUpperCase()}`,
      userId: login.id,
      agencyName: `Horizon ${suffix}`,
      businessType: "travel_agency" as const,
      addressLine1: "Unit 4, Linking Road",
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

describe("agent-managed bookings and automatic document advance", () => {
  async function addApplicant(
    t: ReturnType<typeof newTest>,
    applicationId: Id<"applications">,
    userId: Id<"users">,
  ) {
    const now = Date.now();
    return await t.run((ctx) =>
      ctx.db.insert("applicants", {
        applicationId,
        userId,
        isPrimary: true,
        orderIndex: 0,
        firstName: "Asha",
        lastName: "Mehta",
        createdAt: now,
        updatedAt: now,
      }),
    );
  }

  async function partnerDraft() {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const partner = await makePartnerFixture(t);
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "draft",
    });
    await t.run((ctx) => ctx.db.patch(applicationId, { partnerId: partner.partnerId }));
    return { t, customer, cat, partner, applicationId };
  }

  test("the traveller cannot edit an agent's draft, but the agent can", async () => {
    const { t, customer, partner, applicationId } = await partnerDraft();
    const traveller = as(t, customer.clerkId);
    const agent = as(t, partner.login.clerkId);
    const applicantId = await addApplicant(t, applicationId, customer.id);
    const date = futureDate(20);

    const attempts: Array<() => Promise<unknown>> = [
      () =>
        traveller.mutation(api.applications.saveDraftStep, {
          applicationId,
          patch: { travelPurpose: "Traveller edit" },
        }),
      () =>
        traveller.mutation(api.applicants.upsert, {
          applicationId,
          applicantId,
          data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
        }),
      () =>
        traveller.mutation(api.appointments.setAppointmentPreferences, {
          applicationId,
          preferredDates: [date],
          unavailableDates: [],
        }),
    ];
    for (const attempt of attempts) {
      expect(await codeOf(attempt)).toBe("FORBIDDEN");
    }

    await agent.mutation(api.applications.saveDraftStep, {
      applicationId,
      patch: { travelPurpose: "Agent edit" },
    });
    await agent.mutation(api.applicants.upsert, {
      applicationId,
      applicantId,
      data: { firstName: "Asha", lastName: "Mehta", isPrimary: true },
    });
    await agent.mutation(api.appointments.setAppointmentPreferences, {
      applicationId,
      preferredDates: [date],
      unavailableDates: [],
    });
    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.travelPurpose).toBe("Agent edit");
  });

  async function documentsPendingWithOneRequirement(opts: { partner: boolean }) {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const partner = opts.partner ? await makePartnerFixture(t) : null;
    await t.run((ctx) =>
      ctx.db.insert("visaRequirements", {
        visaProductId: cat.productId,
        documentKey: "passport_front",
        label: "Passport front",
        isMandatory: true,
        appliesTo: "all",
        allowedMimeTypes: ["application/pdf"],
        maxSizeBytes: 5_000_000,
        displayOrder: 0,
        createdAt: Date.now(),
      }),
    );
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      status: "documents_pending",
    });
    if (partner) {
      await t.run((ctx) =>
        ctx.db.patch(applicationId, { partnerId: partner.partnerId }),
      );
    }
    const applicantId = await addApplicant(t, applicationId, customer.id);
    const upload = async (clerkId: string) => {
      const storageId = await t.run((ctx) =>
        ctx.storage.store(new Blob(["passport bytes"])),
      );
      await as(t, clerkId).mutation(api.documents.attach, {
        applicationId,
        applicantId,
        storageId,
        documentKey: "passport_front",
        fileName: "passport.pdf",
        mimeType: "application/pdf",
        size: 14,
      });
    };
    const status = async () =>
      (await t.run((ctx) => ctx.db.get(applicationId)))?.status;
    return { t, customer, partner, applicationId, applicantId, upload, status };
  }

  test("a partner's upload never advances the status", async () => {
    const { partner, upload, status } = await documentsPendingWithOneRequirement({
      partner: true,
    });
    await upload(partner!.login.clerkId);
    expect(await status()).toBe("documents_pending");
  });

  test("an open document request blocks the automatic advance", async () => {
    const { t, customer, applicationId, applicantId, upload, status } =
      await documentsPendingWithOneRequirement({ partner: false });
    const staff = await makeUser(t, { role: "admin" });
    await t.run((ctx) =>
      ctx.db.insert("documentRequests", {
        applicationId,
        applicantId,
        userId: customer.id,
        requestedBy: staff.id,
        documentKey: "bank_statement",
        label: "Bank statement",
        reason: "Needed for review",
        status: "open",
        createdAt: Date.now(),
      }),
    );
    await upload(customer.clerkId);
    expect(await status()).toBe("documents_pending");
  });

  test("the automatic advance tells the customer through the normal status notification", async () => {
    const { t, customer, applicationId, upload, status } =
      await documentsPendingWithOneRequirement({ partner: false });
    await upload(customer.clerkId);
    expect(await status()).toBe("documents_submitted");
    await drainScheduled();
    const notes = await t.run((ctx) =>
      ctx.db
        .query("notifications")
        .withIndex("by_userId", (q) => q.eq("userId", customer.id))
        .collect(),
    );
    expect(
      notes.some(
        (n) =>
          n.type === NOTIFICATION_TYPES.APPLICATION_STATUS_CHANGED &&
          n.applicationId === applicationId,
      ),
    ).toBe(true);
  });

  test("staff cannot move a draft through updateStatus", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const admin = await makeUser(t, { role: "admin" });
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "draft",
    });
    for (const force of [false, true]) {
      expect(
        await codeOf(() =>
          as(t, admin.clerkId).mutation(api.applications.updateStatus, {
            applicationId,
            status: "documents_pending",
            force,
          }),
        ),
      ).toBe("INVALID_TRANSITION");
    }
    expect((await t.run((ctx) => ctx.db.get(applicationId)))?.status).toBe("draft");
  });

  test("staff can cancel a draft, and getForAdmin offers only that", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const admin = await makeUser(t, { role: "admin" });
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, {
      owner,
      catalogue: cat,
      status: "draft",
    });
    const asAdmin = as(t, admin.clerkId);

    const detail = await asAdmin.query(api.applications.getForAdmin, { applicationId });
    expect(detail.allowedTransitions).toEqual(["cancelled"]);

    await asAdmin.mutation(api.applications.updateStatus, {
      applicationId,
      status: "cancelled",
    });
    const row = await t.run((ctx) => ctx.db.get(applicationId));
    expect(row?.status).toBe("cancelled");
    expect(row?.isDraft).toBe(false);
    await drainScheduled();
  });
});

describe("travellers after submit", () => {
  async function submittedWithApplicant() {
    const t = newTest();
    const owner = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, { owner, catalogue: cat, status: "submitted" });
    const now = Date.now();
    const applicantId = await t.run((ctx) =>
      ctx.db.insert("applicants", {
        applicationId,
        userId: owner.id,
        isPrimary: true,
        orderIndex: 0,
        firstName: "Asha",
        lastName: "Mehta",
        createdAt: now,
        updatedAt: now,
      }),
    );
    return { t, owner, cat, applicationId, applicantId };
  }
  const data = { firstName: "Ravi", lastName: "Mehta" };

  test("the owner cannot add or remove a traveller once submitted", async () => {
    const { t, owner, applicationId, applicantId } = await submittedWithApplicant();
    const me = as(t, owner.clerkId);
    expect(
      await codeOf(() => me.mutation(api.applicants.upsert, { applicationId, data })),
    ).toBe("NOT_EDITABLE");
    expect(
      await codeOf(() => me.mutation(api.applicants.remove, { applicationId, applicantId })),
    ).toBe("NOT_EDITABLE");
  });

  test("the owner can still edit an existing traveller after submit", async () => {
    const { t, owner, applicationId, applicantId } = await submittedWithApplicant();
    await as(t, owner.clerkId).mutation(api.applicants.upsert, {
      applicationId,
      applicantId,
      data: { firstName: "Asha", lastName: "Mehta", passportNumber: "P1234567" },
    });
    const row = await t.run((ctx) => ctx.db.get(applicantId));
    expect(row?.passportNumber).toBe("P1234567");
  });

  test("staff with the update grant can still add a traveller", async () => {
    const { t, applicationId } = await submittedWithApplicant();
    const admin = await makeUser(t, { role: "admin" });
    await as(t, admin.clerkId).mutation(api.applicants.upsert, { applicationId, data });
    const rows = await t.run((ctx) =>
      ctx.db
        .query("applicants")
        .withIndex("by_application_order", (q) => q.eq("applicationId", applicationId))
        .collect(),
    );
    expect(rows).toHaveLength(2);
  });
});
