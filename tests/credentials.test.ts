/**
 * Appointment-portal credential vault.
 *
 * The rules under test:
 *   • secrets are stored only as AES-GCM ciphertext and never come back from a
 *     query;
 *   • a B2C customer reaches their own record, a partner reaches only their own
 *     customers' records, and neither can cross to the other's scope;
 *   • staff need `credential:reveal` (or are the assigned agent), and every
 *     reveal leaves an audit row that carries no secret;
 *   • no key, no storage — there is no plaintext fallback.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  as,
  codeOf,
  makeApplication,
  makeCatalogue,
  makeUser,
  newTest,
  type CatalogueFixture,
  type T,
  type UserFixture,
} from "./harness";

// Generated per run, so no credential-shaped literal lives in the source.
const RUN = Math.random().toString(36).slice(2, 10);
const SECRETS = {
  loginId: `login-${RUN}`,
  password: `Pw-${RUN}-Xq7!`,
  answers: [`answer-a-${RUN}`, `answer-b-${RUN}`, `answer-c-${RUN}`],
};

const CREDENTIAL_INPUT = {
  loginId: SECRETS.loginId,
  password: SECRETS.password,
  securityQuestions: [
    { question: "Name of your first pet?", answer: SECRETS.answers[0] },
    { question: "City you were born in?", answer: SECRETS.answers[1] },
    { question: "Your primary school?", answer: SECRETS.answers[2] },
  ],
};

const ALL_SECRET_STRINGS = [SECRETS.loginId, SECRETS.password, ...SECRETS.answers];

let savedKey: string | undefined;

beforeEach(() => {
  savedKey = process.env.CREDENTIALS_ENCRYPTION_KEY;
  // 32 bytes of 0x07, base64.
  process.env.CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
});

afterEach(() => {
  if (savedKey === undefined) delete process.env.CREDENTIALS_ENCRYPTION_KEY;
  else process.env.CREDENTIALS_ENCRYPTION_KEY = savedKey;
});

/* -------------------------------------------------------------------------- */
/*                                  fixtures                                  */
/* -------------------------------------------------------------------------- */

interface PartnerFixture {
  partnerId: Id<"partners">;
  login: UserFixture;
}

async function makePartner(t: T): Promise<PartnerFixture> {
  const suffix = Math.random().toString(36).slice(2, 8);
  const login = await makeUser(t, { role: "partner" });
  const now = Date.now();
  const partnerId = await t.run(async (ctx) =>
    ctx.db.insert("partners", {
      partnerCode: `VDP-${suffix.toUpperCase()}`,
      userId: login.id,
      agencyName: `Agency ${suffix}`,
      businessType: "travel_agency",
      addressLine1: "1 Test Road",
      city: "Mumbai",
      country: "India",
      contactPersonName: "Agent",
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

/** A partner-placed booking with its partnerCustomers row. */
async function makePartnerBooking(
  t: T,
  partner: PartnerFixture,
  catalogue: CatalogueFixture,
): Promise<{
  applicationId: Id<"applications">;
  traveller: UserFixture;
  partnerCustomerId: Id<"partnerCustomers">;
}> {
  const traveller = await makeUser(t);
  const applicationId = await makeApplication(t, { owner: traveller, catalogue });
  const partnerCustomerId = await t.run(async (ctx) => {
    await ctx.db.patch(applicationId, {
      partnerId: partner.partnerId,
      createdByPartnerUserId: partner.login.id,
    });
    return await ctx.db.insert("partnerCustomers", {
      partnerId: partner.partnerId,
      userId: traveller.id,
      fullName: "Test Traveller",
      email: traveller.email,
      bookingCount: 1,
      isArchived: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  });
  return { applicationId, traveller, partnerCustomerId };
}

async function allCredentialRows(t: T) {
  return await t.run((ctx) => ctx.db.query("appointmentCredentials").collect());
}

/* -------------------------------------------------------------------------- */
/*                                    tests                                   */
/* -------------------------------------------------------------------------- */

describe("B2C customer vault", () => {
  test("save then reveal round-trips, and ciphertext is not plaintext", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const me = as(t, customer.clerkId);

    await me.action(api.appointmentCredentials.save, {
      target: { kind: "self" },
      ...CREDENTIAL_INPUT,
    });

    const rows = await allCredentialRows(t);
    expect(rows).toHaveLength(1);
    expect(rows[0].scope).toBe("user");
    expect(rows[0].userId).toBe(customer.id);
    expect(rows[0].partnerCustomerId).toBeUndefined();

    const stored = JSON.stringify(rows[0]);
    for (const secret of ALL_SECRET_STRINGS) expect(stored).not.toContain(secret);
    expect(rows[0].loginIdCipher.startsWith("v1:")).toBe(true);
    expect(rows[0].passwordCipher.split(":")).toHaveLength(3);
    expect(rows[0].loginIdHint).toBe(`${SECRETS.loginId.slice(0, 2)}•••`);

    const revealed = await me.action(api.appointmentCredentials.reveal, {
      target: { kind: "self" },
    });
    expect(revealed.loginId).toBe(SECRETS.loginId);
    expect(revealed.password).toBe(SECRETS.password);
    expect(revealed.securityQuestions.map((q) => q.answer)).toEqual(SECRETS.answers);
  });

  test("two saves of the same secret never share an IV", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const me = as(t, customer.clerkId);

    await me.action(api.appointmentCredentials.save, {
      target: { kind: "self" },
      ...CREDENTIAL_INPUT,
    });
    const first = (await allCredentialRows(t))[0].passwordCipher;
    await me.action(api.appointmentCredentials.save, {
      target: { kind: "self" },
      ...CREDENTIAL_INPUT,
    });
    const rows = await allCredentialRows(t);
    expect(rows).toHaveLength(1);
    expect(rows[0].passwordCipher).not.toBe(first);
  });

  test("getSummary exposes a hint and the questions, never a secret", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const me = as(t, customer.clerkId);

    const empty = await me.query(api.appointmentCredentials.getSummary, {
      target: { kind: "self" },
    });
    expect(empty.exists).toBe(false);

    await me.action(api.appointmentCredentials.save, {
      target: { kind: "self" },
      ...CREDENTIAL_INPUT,
    });
    const summary = await me.query(api.appointmentCredentials.getSummary, {
      target: { kind: "self" },
    });

    expect(summary.exists).toBe(true);
    expect(summary.questions).toEqual(
      CREDENTIAL_INPUT.securityQuestions.map((q) => q.question),
    );
    const json = JSON.stringify(summary);
    for (const secret of ALL_SECRET_STRINGS) expect(json).not.toContain(secret);
    expect(json).not.toContain("v1:");
    expect(Object.keys(summary).sort()).toEqual(
      ["exists", "loginIdHint", "questions", "updatedAt"].sort(),
    );
  });

  test("saving through an application links it and writes an audit row without secrets", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, { owner: customer, catalogue: cat });

    await as(t, customer.clerkId).action(api.appointmentCredentials.save, {
      target: { kind: "application", applicationId },
      ...CREDENTIAL_INPUT,
    });

    const [row] = await allCredentialRows(t);
    const app = await t.run((ctx) => ctx.db.get(applicationId));
    expect(app?.portalCredentialId).toBe(row._id);

    const audits = await t.run((ctx) =>
      ctx.db
        .query("auditLogs")
        .withIndex("by_action", (q) => q.eq("action", "credential.updated"))
        .collect(),
    );
    expect(audits).toHaveLength(1);
    const json = JSON.stringify(audits[0]);
    for (const secret of [...ALL_SECRET_STRINGS, row.loginIdHint]) {
      expect(json).not.toContain(secret);
    }
  });

  test("a stranger cannot reach someone else's application credentials", async () => {
    const t = newTest();
    const owner = await makeUser(t);
    const stranger = await makeUser(t);
    const cat = await makeCatalogue(t);
    const applicationId = await makeApplication(t, { owner, catalogue: cat });
    await as(t, owner.clerkId).action(api.appointmentCredentials.save, {
      target: { kind: "application", applicationId },
      ...CREDENTIAL_INPUT,
    });

    const target = { kind: "application" as const, applicationId };
    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).action(api.appointmentCredentials.reveal, { target }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() =>
        as(t, stranger.clerkId).query(api.appointmentCredentials.getSummary, { target }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("a signed-out caller gets nothing", async () => {
    const t = newTest();
    expect(
      await codeOf(() =>
        t.action(api.appointmentCredentials.reveal, { target: { kind: "self" } }),
      ),
    ).toBe("UNAUTHENTICATED");
  });
});

describe("validation", () => {
  test("exactly three security questions are required", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const me = as(t, customer.clerkId);

    for (const count of [0, 2, 4]) {
      const questions = Array.from({ length: count }, (_, i) => ({
        question: `Question number ${i}?`,
        answer: "an answer",
      }));
      expect(
        await codeOf(() =>
          me.action(api.appointmentCredentials.save, {
            target: { kind: "self" },
            loginId: "a@b.com",
            password: "pw",
            securityQuestions: questions,
          }),
        ),
      ).toBe("VALIDATION");
    }
    expect(await allCredentialRows(t)).toHaveLength(0);
  });

  test("field lengths are enforced after trimming", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const me = as(t, customer.clerkId);
    const save = (patch: Partial<typeof CREDENTIAL_INPUT>) =>
      codeOf(() =>
        me.action(api.appointmentCredentials.save, {
          target: { kind: "self" },
          ...CREDENTIAL_INPUT,
          ...patch,
        }),
      );

    expect(await save({ loginId: "   " })).toBe("VALIDATION");
    expect(await save({ password: "x".repeat(201) })).toBe("VALIDATION");
    expect(
      await save({
        securityQuestions: [
          { question: "ab", answer: "x" },
          ...CREDENTIAL_INPUT.securityQuestions.slice(1),
        ],
      }),
    ).toBe("VALIDATION");
  });
});

describe("configuration", () => {
  test("a missing key refuses to save and stores nothing", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    delete process.env.CREDENTIALS_ENCRYPTION_KEY;

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).action(api.appointmentCredentials.save, {
          target: { kind: "self" },
          ...CREDENTIAL_INPUT,
        }),
      ),
    ).toBe("CREDENTIALS_NOT_CONFIGURED");
    expect(await allCredentialRows(t)).toHaveLength(0);
  });

  test("a key of the wrong length is refused too", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    process.env.CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString("base64");

    expect(
      await codeOf(() =>
        as(t, customer.clerkId).action(api.appointmentCredentials.save, {
          target: { kind: "self" },
          ...CREDENTIAL_INPUT,
        }),
      ),
    ).toBe("CREDENTIALS_NOT_CONFIGURED");
  });

  test("a missing key refuses to reveal", async () => {
    const t = newTest();
    const customer = await makeUser(t);
    const me = as(t, customer.clerkId);
    await me.action(api.appointmentCredentials.save, {
      target: { kind: "self" },
      ...CREDENTIAL_INPUT,
    });
    delete process.env.CREDENTIALS_ENCRYPTION_KEY;

    expect(
      await codeOf(() =>
        me.action(api.appointmentCredentials.reveal, { target: { kind: "self" } }),
      ),
    ).toBe("CREDENTIALS_NOT_CONFIGURED");
  });
});

describe("partner vault", () => {
  test("a partner stores per partner-customer; another partner cannot reach it", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partnerA = await makePartner(t);
    const partnerB = await makePartner(t);
    const booking = await makePartnerBooking(t, partnerA, cat);

    await as(t, partnerA.login.clerkId).action(api.appointmentCredentials.save, {
      target: { kind: "partnerCustomer", partnerCustomerId: booking.partnerCustomerId },
      ...CREDENTIAL_INPUT,
    });

    const [row] = await allCredentialRows(t);
    expect(row.scope).toBe("partnerCustomer");
    expect(row.partnerCustomerId).toBe(booking.partnerCustomerId);
    expect(row.userId).toBeUndefined();

    const mine = await as(t, partnerA.login.clerkId).action(
      api.appointmentCredentials.reveal,
      { target: { kind: "partnerCustomer", partnerCustomerId: booking.partnerCustomerId } },
    );
    expect(mine.password).toBe(SECRETS.password);

    const b = as(t, partnerB.login.clerkId);
    const byCustomer = {
      kind: "partnerCustomer" as const,
      partnerCustomerId: booking.partnerCustomerId,
    };
    const byApplication = {
      kind: "application" as const,
      applicationId: booking.applicationId,
    };
    expect(
      await codeOf(() => b.action(api.appointmentCredentials.reveal, { target: byCustomer })),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() => b.query(api.appointmentCredentials.getSummary, { target: byCustomer })),
    ).toBe("NOT_FOUND");
    expect(
      await codeOf(() => b.action(api.appointmentCredentials.reveal, { target: byApplication })),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() =>
        b.action(api.appointmentCredentials.save, {
          target: byApplication,
          ...CREDENTIAL_INPUT,
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("a partner reaches the record through their own application", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const booking = await makePartnerBooking(t, partner, cat);
    const target = { kind: "application" as const, applicationId: booking.applicationId };
    const p = as(t, partner.login.clerkId);

    await p.action(api.appointmentCredentials.save, { target, ...CREDENTIAL_INPUT });
    const summary = await p.query(api.appointmentCredentials.getSummary, { target });
    expect(summary.exists).toBe(true);

    const [row] = await allCredentialRows(t);
    expect(row.scope).toBe("partnerCustomer");
    const app = await t.run((ctx) => ctx.db.get(booking.applicationId));
    expect(app?.portalCredentialId).toBe(row._id);
  });

  test("the traveller cannot reveal a partner-scoped record", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const booking = await makePartnerBooking(t, partner, cat);
    await as(t, partner.login.clerkId).action(api.appointmentCredentials.save, {
      target: { kind: "partnerCustomer", partnerCustomerId: booking.partnerCustomerId },
      ...CREDENTIAL_INPUT,
    });

    const traveller = as(t, booking.traveller.clerkId);
    expect(
      await codeOf(() =>
        traveller.action(api.appointmentCredentials.reveal, {
          target: { kind: "application", applicationId: booking.applicationId },
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() =>
        traveller.action(api.appointmentCredentials.reveal, { target: { kind: "self" } }),
      ),
    ).toBe("NOT_FOUND"); // their own (empty) user-scoped slot, not the agency's
    expect(
      await codeOf(() =>
        traveller.action(api.appointmentCredentials.reveal, {
          target: { kind: "partnerCustomer", partnerCustomerId: booking.partnerCustomerId },
        }),
      ),
    ).toBe("NO_PARTNER_ACCOUNT");
  });

  test("a partner cannot reach a user-scoped record", async () => {
    const t = newTest();
    const cat = await makeCatalogue(t);
    const partner = await makePartner(t);
    const customer = await makeUser(t);
    const applicationId = await makeApplication(t, { owner: customer, catalogue: cat });
    await as(t, customer.clerkId).action(api.appointmentCredentials.save, {
      target: { kind: "application", applicationId },
      ...CREDENTIAL_INPUT,
    });

    const p = as(t, partner.login.clerkId);
    expect(
      await codeOf(() =>
        p.action(api.appointmentCredentials.reveal, {
          target: { kind: "application", applicationId },
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() =>
        p.action(api.appointmentCredentials.reveal, { target: { kind: "self" } }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("staff access", () => {
  async function seeded() {
    const t = newTest();
    const customer = await makeUser(t);
    const cat = await makeCatalogue(t);
    const agent = await makeUser(t, { role: "visa_agent" });
    const applicationId = await makeApplication(t, {
      owner: customer,
      catalogue: cat,
      assignedAgentId: agent.id,
    });
    await as(t, customer.clerkId).action(api.appointmentCredentials.save, {
      target: { kind: "application", applicationId },
      ...CREDENTIAL_INPUT,
    });
    return { t, customer, cat, agent, applicationId };
  }

  test("a support agent is refused", async () => {
    const { t, applicationId } = await seeded();
    const support = await makeUser(t, { role: "support_agent" });
    const s = as(t, support.clerkId);
    const target = { kind: "application" as const, applicationId };

    expect(
      await codeOf(() => s.action(api.appointmentCredentials.reveal, { target })),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() => s.query(api.appointmentCredentials.getSummary, { target })),
    ).toBe("FORBIDDEN");
  });

  test("a manager can reveal, and the audit row carries no secret", async () => {
    const { t, applicationId } = await seeded();
    const manager = await makeUser(t, { role: "manager" });

    const revealed = await as(t, manager.clerkId).action(
      api.appointmentCredentials.reveal,
      { target: { kind: "application", applicationId } },
    );
    expect(revealed.password).toBe(SECRETS.password);

    const audits = await t.run((ctx) =>
      ctx.db
        .query("auditLogs")
        .withIndex("by_action", (q) => q.eq("action", "credential.revealed"))
        .collect(),
    );
    expect(audits).toHaveLength(1);
    expect(audits[0].actorUserId).toBe(manager.id);
    expect(audits[0].entityType).toBe("credential");
    const [row] = await allCredentialRows(t);
    expect(audits[0].entityId).toBe(row._id);

    const json = JSON.stringify(audits[0]);
    for (const secret of [...ALL_SECRET_STRINGS, row.loginIdHint, row.loginIdCipher]) {
      expect(json).not.toContain(secret);
    }

    // Every reveal is its own row.
    await as(t, manager.clerkId).action(api.appointmentCredentials.reveal, {
      target: { kind: "application", applicationId },
    });
    const again = await t.run((ctx) =>
      ctx.db
        .query("auditLogs")
        .withIndex("by_action", (q) => q.eq("action", "credential.revealed"))
        .collect(),
    );
    expect(again).toHaveLength(2);
  });

  test("the assigned visa agent can reveal; an unassigned one cannot", async () => {
    const { t, agent, applicationId } = await seeded();
    const other = await makeUser(t, { role: "visa_agent" });
    const target = { kind: "application" as const, applicationId };

    const revealed = await as(t, agent.clerkId).action(
      api.appointmentCredentials.reveal,
      { target },
    );
    expect(revealed.loginId).toBe(SECRETS.loginId);

    expect(
      await codeOf(() =>
        as(t, other.clerkId).action(api.appointmentCredentials.reveal, { target }),
      ),
    ).toBe("FORBIDDEN");
  });

  test("the assigned visa agent cannot overwrite; a manager can", async () => {
    const { t, agent, applicationId } = await seeded();
    const manager = await makeUser(t, { role: "manager" });
    const target = { kind: "application" as const, applicationId };

    expect(
      await codeOf(() =>
        as(t, agent.clerkId).action(api.appointmentCredentials.save, {
          target,
          ...CREDENTIAL_INPUT,
        }),
      ),
    ).toBe("FORBIDDEN");

    await as(t, manager.clerkId).action(api.appointmentCredentials.save, {
      target,
      ...CREDENTIAL_INPUT,
      password: "Rotated-Pw-1",
    });
    expect(await allCredentialRows(t)).toHaveLength(1);
    const revealed = await as(t, manager.clerkId).action(
      api.appointmentCredentials.reveal,
      { target },
    );
    expect(revealed.password).toBe("Rotated-Pw-1");
  });

  test("a revoked credential:reveal grant takes the manager's access away", async () => {
    const { t, applicationId } = await seeded();
    const manager = await makeUser(t, {
      role: "manager",
      revokedPermissions: ["credential:reveal"],
    });
    expect(
      await codeOf(() =>
        as(t, manager.clerkId).action(api.appointmentCredentials.reveal, {
          target: { kind: "application", applicationId },
        }),
      ),
    ).toBe("FORBIDDEN");
  });
});
