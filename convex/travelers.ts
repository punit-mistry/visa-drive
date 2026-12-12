import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { assertNotManagedByAgent, authError, requireUser } from "./lib/auth";
import { applyTravelerToApplication } from "./lib/travellers";
import { APPLICATION_STATUS_CONFIG } from "../lib/constants/statuses";
import type { ApplicationStatus } from "../lib/constants/statuses";

/* ============================================================================
 * Saved traveller profiles.
 *
 * Purely a convenience store owned by one customer — never staff-readable and
 * never reachable by id alone. Every handler here re-checks `userId` against
 * the signed-in user, because a traveller row holds passport data.
 * ========================================================================== */

const addressValidator = v.object({
  line1: v.string(),
  line2: v.optional(v.string()),
  city: v.string(),
  state: v.optional(v.string()),
  postalCode: v.optional(v.string()),
  country: v.string(),
});

const travelerDataValidator = v.object({
  label: v.string(),
  firstName: v.string(),
  middleName: v.optional(v.string()),
  lastName: v.string(),
  dateOfBirth: v.optional(v.number()),
  gender: v.optional(v.string()),
  nationality: v.optional(v.string()),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  address: v.optional(addressValidator),
  passportNumber: v.optional(v.string()),
  passportIssueDate: v.optional(v.number()),
  passportExpiryDate: v.optional(v.number()),
  passportIssuingCountry: v.optional(v.string()),
  isSelf: v.optional(v.boolean()),
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    // Profiles a partner saved for this person live in the partner's book,
    // not the customer's own.
    const rows = await ctx.db
      .query("travelers")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(100);
    return rows.filter((r) => !r.partnerId).slice(0, 50);
  },
});

export const upsert = mutation({
  args: {
    travelerId: v.optional(v.id("travelers")),
    data: travelerDataValidator,
  },
  returns: v.object({ travelerId: v.id("travelers") }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    const { isSelf, ...fields } = args.data;

    if (fields.firstName.trim() === "" || fields.lastName.trim() === "") {
      throw new ConvexError({
        code: "INVALID_TRAVELLER",
        message: "A saved traveller needs a first and last name.",
      });
    }

    const existing = (
      await ctx.db
        .query("travelers")
        .withIndex("by_userId", (q) => q.eq("userId", user._id))
        .collect()
    ).filter((r) => !r.partnerId);

    if (args.travelerId) {
      const traveler = await ctx.db.get(args.travelerId);
      if (!traveler || traveler.userId !== user._id || traveler.partnerId) {
        authError("NOT_FOUND", "Saved traveller not found.");
      }

      await ctx.db.patch(traveler._id, {
        ...fields,
        isSelf: isSelf ?? traveler.isSelf,
        updatedAt: now,
      });

      if (isSelf === true) await clearOtherSelf(ctx, existing, traveler._id);
      return { travelerId: traveler._id };
    }

    if (existing.length >= 50) {
      throw new ConvexError({
        code: "TOO_MANY_TRAVELLERS",
        message: "You can save up to 50 traveller profiles.",
      });
    }

    const travelerId = await ctx.db.insert("travelers", {
      userId: user._id,
      ...fields,
      isSelf: isSelf === true,
      createdAt: now,
      updatedAt: now,
    });

    if (isSelf === true) await clearOtherSelf(ctx, existing, travelerId);

    return { travelerId };
  },
});

async function clearOtherSelf(
  ctx: MutationCtx,
  siblings: Doc<"travelers">[],
  keepId: Id<"travelers">,
): Promise<void> {
  for (const sibling of siblings) {
    if (sibling._id !== keepId && sibling.isSelf) {
      await ctx.db.patch(sibling._id, { isSelf: false });
    }
  }
}

export const remove = mutation({
  args: { travelerId: v.id("travelers") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const traveler = await ctx.db.get(args.travelerId);
    if (!traveler || traveler.userId !== user._id || traveler.partnerId) {
      authError("NOT_FOUND", "Saved traveller not found.");
    }

    // Applicants already copied from this profile keep their data — they are
    // snapshots, not references, so deleting the profile is non-destructive.
    await ctx.db.delete(args.travelerId);
    return null;
  },
});

/**
 * Copy a saved profile onto an application as an applicant (or refresh an
 * existing applicant from it). Owner only — staff never touch a customer's
 * private traveller book.
 */
export const applyToApplication = mutation({
  args: {
    travelerId: v.id("travelers"),
    applicationId: v.id("applications"),
    applicantId: v.optional(v.id("applicants")),
    isPrimary: v.optional(v.boolean()),
  },
  returns: v.object({ applicantId: v.id("applicants") }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);

    const traveler = await ctx.db.get(args.travelerId);
    if (!traveler || traveler.userId !== user._id || traveler.partnerId) {
      authError("NOT_FOUND", "Saved traveller not found.");
    }

    const application = await ctx.db.get(args.applicationId);
    if (!application) authError("NOT_FOUND", "Application not found.");
    if (application.userId !== user._id) {
      authError("FORBIDDEN", "You do not have access to this application.");
    }
    await assertNotManagedByAgent(ctx, application, false);

    const config =
      APPLICATION_STATUS_CONFIG[application.status as ApplicationStatus];
    if (!config?.customerCanUpload) {
      throw new ConvexError({
        code: "APPLICATION_LOCKED",
        message: "This application can no longer be edited.",
      });
    }

    // Price is frozen at submit: a saved profile may fill an existing traveller
    // but not add a new one.
    if (!application.isDraft && !args.applicantId) {
      throw new ConvexError({
        code: "NOT_EDITABLE",
        message:
          "Your booking is submitted. To add or remove a traveller, contact VisaDrive.",
      });
    }

    return await applyTravelerToApplication(ctx, {
      traveler,
      application,
      applicantId: args.applicantId,
      isPrimary: args.isPrimary,
    });
  },
});
