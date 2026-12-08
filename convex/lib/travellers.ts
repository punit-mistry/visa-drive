import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { recountApplicationDocuments } from "../documents";
import { authError } from "./auth";

/* ============================================================================
 * Saved traveller -> applicant, shared by the customer's own book
 * (`travelers.applyToApplication`) and a partner's customer book
 * (`partnerBookings.applySavedTravellers`). Callers do the authorisation and
 * the "is this booking still editable" check; this only moves the data.
 * ========================================================================== */

const GENDERS = ["male", "female", "other", "prefer_not_to_say"] as const;

/** `travelers.gender` is free text; `applicants.gender` is a closed union. */
export function narrowGender(
  gender: string | undefined,
): (typeof GENDERS)[number] | undefined {
  if (!gender) return undefined;
  const normalised = gender.trim().toLowerCase().replace(/\s+/g, "_");
  return (GENDERS as readonly string[]).includes(normalised)
    ? (normalised as (typeof GENDERS)[number])
    : undefined;
}

export const MAX_APPLICANTS = 20;

export function applicantFieldsFromTraveler(
  traveler: Doc<"travelers">,
  now: number,
) {
  return {
    travelerId: traveler._id,
    firstName: traveler.firstName,
    middleName: traveler.middleName,
    lastName: traveler.lastName,
    dateOfBirth: traveler.dateOfBirth,
    gender: narrowGender(traveler.gender),
    nationality: traveler.nationality,
    email: traveler.email,
    phone: traveler.phone,
    address: traveler.address,
    passportNumber: traveler.passportNumber,
    passportIssueDate: traveler.passportIssueDate,
    passportExpiryDate: traveler.passportExpiryDate,
    passportIssuingCountry: traveler.passportIssuingCountry,
    // Newer fields: only written when the profile has them, so refreshing from
    // an older profile never blanks what the applicant already holds.
    ...(traveler.maritalStatus ? { maritalStatus: traveler.maritalStatus } : {}),
    ...(traveler.occupation ? { occupation: traveler.occupation } : {}),
    ...(traveler.passportIssuingAuthority
      ? { passportIssuingAuthority: traveler.passportIssuingAuthority }
      : {}),
    updatedAt: now,
  };
}

/**
 * Copy one saved profile onto an application as an applicant, or refresh an
 * existing one. Re-applying the same profile updates rather than duplicates.
 */
export async function applyTravelerToApplication(
  ctx: MutationCtx,
  args: {
    traveler: Doc<"travelers">;
    application: Doc<"applications">;
    applicantId?: Id<"applicants">;
    isPrimary?: boolean;
  },
): Promise<{ applicantId: Id<"applicants"> }> {
  const { traveler, application } = args;
  const now = Date.now();
  const fields = applicantFieldsFromTraveler(traveler, now);

  if (args.applicantId) {
    const applicant = await ctx.db.get(args.applicantId);
    if (!applicant || applicant.applicationId !== application._id) {
      authError("NOT_FOUND", "That traveller is not on this application.");
    }
    await ctx.db.patch(applicant._id, fields);
    return { applicantId: applicant._id };
  }

  const siblings = await ctx.db
    .query("applicants")
    .withIndex("by_application_order", (q) =>
      q.eq("applicationId", application._id),
    )
    .collect();

  const alreadyThere = siblings.find((s) => s.travelerId === traveler._id);
  if (alreadyThere) {
    await ctx.db.patch(alreadyThere._id, fields);
    return { applicantId: alreadyThere._id };
  }

  if (siblings.length >= MAX_APPLICANTS) {
    throw new ConvexError({
      code: "TOO_MANY_TRAVELLERS",
      message: "An application can hold at most 20 travellers.",
    });
  }

  const applicantId = await ctx.db.insert("applicants", {
    applicationId: application._id,
    userId: application.userId,
    isPrimary: args.isPrimary === true || siblings.length === 0,
    orderIndex: siblings.reduce((max, s) => Math.max(max, s.orderIndex), -1) + 1,
    ...fields,
    createdAt: now,
  });

  if (args.isPrimary === true) {
    for (const sibling of siblings) {
      if (sibling.isPrimary) await ctx.db.patch(sibling._id, { isPrimary: false });
    }
  }

  await ctx.db.patch(application._id, { updatedAt: now });
  await recountApplicationDocuments(ctx, application._id);

  return { applicantId };
}
