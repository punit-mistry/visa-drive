import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { requireCredentialAccess } from "./lib/auth";
import { AUDIT_ACTIONS, recordAudit } from "./lib/audit";
import {
  CREDENTIALS_KEY_VERSION,
  assertCredentialKeyConfigured,
  decryptSecret,
  encryptSecret,
} from "./lib/crypto";

/* ============================================================================
 * Appointment-portal credential vault.
 *
 * These are logins for an EXTERNAL visa-appointment portal, never VisaDrive
 * logins. Rules this file exists to hold:
 *
 *  - Secrets are encrypted and decrypted in ACTIONS only (real entropy for the
 *    GCM IV). Queries and mutations only ever see ciphertext.
 *  - Every action first asks an internal query/mutation to authorise the
 *    caller; the mutation that writes (or audits a reveal) re-verifies access
 *    in its own transaction. Nothing the client sends decides ownership.
 *  - Ciphertext never leaves the backend. `getSummary` returns a masked hint
 *    and the question text, never an answer.
 *  - Audit metadata carries ids and field names only. No secret, no hint.
 * ========================================================================== */

const target = v.union(
  v.object({ kind: v.literal("self") }),
  v.object({
    kind: v.literal("partnerCustomer"),
    partnerCustomerId: v.id("partnerCustomers"),
  }),
  v.object({ kind: v.literal("application"), applicationId: v.id("applications") }),
);

const questionInput = v.object({ question: v.string(), answer: v.string() });

const SECURITY_QUESTION_COUNT = 3;

function invalid(message: string): never {
  throw new ConvexError({ code: "VALIDATION", message });
}

function boundedText(value: string, label: string, min: number, max: number): string {
  const text = value.trim();
  if (text.length < min || text.length > max) {
    invalid(
      min <= 1
        ? `${label} must be between 1 and ${max} characters.`
        : `${label} must be between ${min} and ${max} characters.`,
    );
  }
  return text;
}

/** `ab•••@x.com` for an email, first two characters + bullets otherwise. */
export function maskLoginId(loginId: string): string {
  const at = loginId.indexOf("@");
  if (at > 0) {
    return `${loginId.slice(0, Math.min(2, at))}•••${loginId.slice(at)}`;
  }
  return `${loginId.slice(0, 2)}•••`;
}

/* -------------------------------- summary --------------------------------- */

export const getSummary = query({
  args: { target },
  returns: v.object({
    exists: v.boolean(),
    loginIdHint: v.union(v.string(), v.null()),
    questions: v.array(v.string()),
    updatedAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    const access = await requireCredentialAccess(ctx, args.target, "read");
    const record = access.record;
    if (!record) {
      return { exists: false, loginIdHint: null, questions: [], updatedAt: null };
    }
    return {
      exists: true,
      loginIdHint: record.loginIdHint,
      questions: record.securityQuestions.map((q) => q.question),
      updatedAt: record.updatedAt,
    };
  },
});

/* ---------------------------------- save ---------------------------------- */

/** Early refusal, before any encryption work. Returns nothing. */
export const authorise = internalQuery({
  args: { target, mode: v.union(v.literal("write"), v.literal("reveal")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireCredentialAccess(ctx, args.target, args.mode);
    return null;
  },
});

export const store = internalMutation({
  args: {
    target,
    loginIdCipher: v.string(),
    passwordCipher: v.string(),
    securityQuestions: v.array(
      v.object({ question: v.string(), answerCipher: v.string() }),
    ),
    loginIdHint: v.string(),
    keyVersion: v.number(),
  },
  returns: v.object({ updatedAt: v.number() }),
  handler: async (ctx, args) => {
    // Re-verified here: this transaction, not the earlier query, is what
    // decides whether the write happens.
    const access = await requireCredentialAccess(ctx, args.target, "write");
    if (args.securityQuestions.length !== SECURITY_QUESTION_COUNT) {
      invalid("Exactly three security questions are required.");
    }

    const now = Date.now();
    const fields = {
      loginIdCipher: args.loginIdCipher,
      passwordCipher: args.passwordCipher,
      securityQuestions: args.securityQuestions,
      loginIdHint: args.loginIdHint,
      keyVersion: args.keyVersion,
      updatedAt: now,
      updatedByUserId: access.user._id,
    };

    let credentialId: Id<"appointmentCredentials">;
    if (access.record) {
      credentialId = access.record._id;
      await ctx.db.patch(credentialId, fields);
    } else {
      credentialId = await ctx.db.insert("appointmentCredentials", {
        scope: access.scope,
        userId: access.userId,
        partnerId: access.partnerId,
        partnerCustomerId: access.partnerCustomerId,
        createdAt: now,
        ...fields,
      });
    }

    if (access.application) {
      await ctx.db.patch(access.application._id, { portalCredentialId: credentialId });
    }

    await recordAudit(ctx, {
      actor: access.user,
      action: AUDIT_ACTIONS.CREDENTIAL_UPDATED,
      entityType: "credential",
      entityId: credentialId,
      summary: "Appointment portal credentials were updated",
      after: {
        scope: access.scope,
        applicationId: access.application?._id,
        changedFields: ["loginId", "password", "securityQuestions"],
        created: !access.record,
      },
    });

    return { updatedAt: now };
  },
});

export const save = action({
  args: {
    target,
    loginId: v.string(),
    password: v.string(),
    securityQuestions: v.array(questionInput),
  },
  returns: v.object({ updatedAt: v.number() }),
  handler: async (ctx, args): Promise<{ updatedAt: number }> => {
    const loginId = boundedText(args.loginId, "Login ID", 1, 200);
    const password = boundedText(args.password, "Password", 1, 200);
    if (args.securityQuestions.length !== SECURITY_QUESTION_COUNT) {
      invalid("Exactly three security questions are required.");
    }
    const questions = args.securityQuestions.map((q) => ({
      question: boundedText(q.question, "Security question", 3, 200),
      answer: boundedText(q.answer, "Security answer", 1, 200),
    }));

    await ctx.runQuery(internal.appointmentCredentials.authorise, {
      target: args.target,
      mode: "write",
    });
    await assertCredentialKeyConfigured();

    const securityQuestions: { question: string; answerCipher: string }[] = [];
    for (const q of questions) {
      securityQuestions.push({
        question: q.question,
        answerCipher: await encryptSecret(q.answer),
      });
    }

    return await ctx.runMutation(internal.appointmentCredentials.store, {
      target: args.target,
      loginIdCipher: await encryptSecret(loginId),
      passwordCipher: await encryptSecret(password),
      securityQuestions,
      loginIdHint: maskLoginId(loginId),
      keyVersion: CREDENTIALS_KEY_VERSION,
    });
  },
});

/* --------------------------------- reveal --------------------------------- */

/**
 * Re-verifies access, audits the reveal, and only then hands back ciphertext.
 * The audit row is written before any decryption, so there is no way to read
 * a secret without leaving a trace.
 */
export const fetchForReveal = internalMutation({
  args: { target },
  returns: v.object({
    loginIdCipher: v.string(),
    passwordCipher: v.string(),
    securityQuestions: v.array(
      v.object({ question: v.string(), answerCipher: v.string() }),
    ),
  }),
  handler: async (ctx, args) => {
    const access = await requireCredentialAccess(ctx, args.target, "reveal");
    const record = access.record;
    if (!record) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "No appointment portal credentials are saved yet.",
      });
    }

    await recordAudit(ctx, {
      actor: access.user,
      action: AUDIT_ACTIONS.CREDENTIAL_REVEALED,
      entityType: "credential",
      entityId: record._id,
      summary: "Appointment portal credentials were revealed",
      after: {
        scope: access.scope,
        applicationId: access.application?._id,
        revealedFields: ["loginId", "password", "securityQuestions"],
      },
    });

    return {
      loginIdCipher: record.loginIdCipher,
      passwordCipher: record.passwordCipher,
      securityQuestions: record.securityQuestions,
    };
  },
});

export const reveal = action({
  args: { target },
  returns: v.object({
    loginId: v.string(),
    password: v.string(),
    securityQuestions: v.array(questionInput),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{
    loginId: string;
    password: string;
    securityQuestions: { question: string; answer: string }[];
  }> => {
    await ctx.runQuery(internal.appointmentCredentials.authorise, {
      target: args.target,
      mode: "reveal",
    });
    await assertCredentialKeyConfigured();

    const stored = await ctx.runMutation(
      internal.appointmentCredentials.fetchForReveal,
      { target: args.target },
    );

    const securityQuestions: { question: string; answer: string }[] = [];
    for (const q of stored.securityQuestions) {
      securityQuestions.push({
        question: q.question,
        answer: await decryptSecret(q.answerCipher),
      });
    }

    return {
      loginId: await decryptSecret(stored.loginIdCipher),
      password: await decryptSecret(stored.passwordCipher),
      securityQuestions,
    };
  },
});
