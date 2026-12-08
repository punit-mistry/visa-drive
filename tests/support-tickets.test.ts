/**
 * Support tickets: the WhatsApp bot flow end to end (B2C and B2B), identity
 * linking, idempotency, and the staff surface in convex/supportTickets.ts.
 * Meta is never contacted: `fetch` is a stub and every secret is a fake value.
 *
 * The webhook helpers are copied (not imported) from whatsapp-backend.test.ts:
 * importing another test file would re-register its suites.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { hmacSha256Hex } from "../convex/lib/crypto";
import {
  as,
  codeOf,
  drainScheduled,
  makeApplication,
  makeCatalogue,
  makeUser,
  newTest,
  type T,
} from "./harness";

const APP_SECRET = "test-app-secret";
const TOKEN = "SECRET_TOKEN_123";
const USER_WA = "919876543210";
const DESCRIPTION = "My payment went through but the booking still shows unpaid";

const ENV_KEYS = [
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_BOT_ENABLED",
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_DEMO_MODE",
  "WHATSAPP_TEST_RECIPIENTS",
];
let savedEnv: Record<string, string | undefined> = {};

function setEnv(overrides: Record<string, string | undefined>) {
  for (const [k, val] of Object.entries(overrides)) {
    if (val === undefined) delete process.env[k];
    else process.env[k] = val;
  }
}

let sendCounter = 0;
const fetchMock = vi.fn();

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  setEnv({
    WHATSAPP_APP_SECRET: APP_SECRET,
    WHATSAPP_VERIFY_TOKEN: "verify-me",
    WHATSAPP_BOT_ENABLED: "true",
    WHATSAPP_ACCESS_TOKEN: TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: "1234567890",
    WHATSAPP_DEMO_MODE: undefined,
    WHATSAPP_TEST_RECIPIENTS: undefined,
  });
  sendCounter = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => {
    sendCounter += 1;
    return new Response(JSON.stringify({ messages: [{ id: `wamid.OUT${sendCounter}` }] }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await drainScheduled();
  vi.unstubAllGlobals();
  setEnv(savedEnv);
});

/* ------------------------------- helpers --------------------------------- */

async function settle(t: T) {
  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 5));
    await t.finishInProgressScheduledFunctions();
  }
}

function messagesPayload(messages: { id: string; from?: string; text?: string; button?: string }[]) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ profile: { name: "Asha" }, wa_id: messages[0]?.from ?? USER_WA }],
              messages: messages.map((m) => {
                const base = { from: m.from ?? USER_WA, id: m.id, timestamp: "1" };
                if (m.button) {
                  return {
                    ...base,
                    type: "interactive",
                    interactive: { type: "list_reply", list_reply: { id: m.button, title: "picked" } },
                  };
                }
                return { ...base, type: "text", text: { body: m.text ?? "" } };
              }),
            },
          },
        ],
      },
    ],
  };
}

async function post(t: T, payload: unknown) {
  const body = JSON.stringify(payload);
  return await t.fetch("/whatsapp-webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": `sha256=${await hmacSha256Hex(APP_SECRET, body)}`,
    },
    body,
  });
}

let wamidCounter = 0;
function nextId() {
  wamidCounter += 1;
  return `wamid.TK${wamidCounter}`;
}

async function say(t: T, text: string, from = USER_WA) {
  expect((await post(t, messagesPayload([{ id: nextId(), from, text }]))).status).toBe(200);
  await settle(t);
}

async function pick(t: T, button: string, from = USER_WA) {
  expect((await post(t, messagesPayload([{ id: nextId(), from, button }]))).status).toBe(200);
  await settle(t);
}

async function readyBot() {
  const t = newTest();
  await t.run(async (ctx) => {
    await ctx.db.insert("appSettings", {
      key: "integrations.whatsappBotEnabled",
      category: "integrations",
      value: true,
      isPublic: false,
      updatedAt: Date.now(),
    });
  });
  return t;
}

/** Raise a ticket by driving the bot. `via` picks the entry point. */
async function raiseTicket(
  t: T,
  opts: { via: "b2c" | "b2b" | "main"; reference?: string; category?: string; from?: string } = { via: "b2c" },
) {
  const from = opts.from ?? USER_WA;
  await say(t, "Hi", from);
  if (opts.via === "b2c") {
    await pick(t, "menu:b2c", from);
    await pick(t, "b2c:ticket", from);
  } else if (opts.via === "b2b") {
    await pick(t, "menu:b2b", from);
    await pick(t, "b2b:ticket", from);
  } else {
    await pick(t, "menu:ticket", from);
    await pick(t, "tc:b2c", from);
  }
  await say(t, opts.reference ?? "skip", from);
  await pick(t, `tcat:${opts.category ?? "payment"}`, from);
  await say(t, DESCRIPTION, from);
  await pick(t, "confirm:yes", from);
}

async function snapshot(t: T) {
  return await t.run(async (ctx) => ({
    contacts: await ctx.db.query("whatsappContacts").collect(),
    conversations: await ctx.db.query("conversations").collect(),
    messages: await ctx.db.query("messages").collect(),
    tickets: await ctx.db.query("supportTickets").collect(),
    events: await ctx.db.query("supportTicketEvents").collect(),
    audits: await ctx.db.query("auditLogs").collect(),
    notifications: await ctx.db.query("notifications").collect(),
  }));
}

/** A ticket straight into the database, for the rate-limit test. */
async function insertTicket(t: T, contactId: Id<"whatsappContacts">, index: number) {
  return await t.run(async (ctx) => {
    const now = Date.now();
    return await ctx.db.insert("supportTickets", {
      referenceId: `TKT-2026-9${String(index).padStart(4, "0")}`,
      customerType: "b2c",
      status: "open",
      priority: "medium",
      category: "other",
      subject: "Seeded",
      description: "Seeded ticket for the rate-limit test",
      identityVerified: false,
      whatsappContactId: contactId,
      source: "whatsapp",
      createdAt: now,
      updatedAt: now,
      lastActivityAt: now,
    });
  });
}

/* -------------------------------------------------------------------------- */
/*                               bot ticket flow                              */
/* -------------------------------------------------------------------------- */

describe("WhatsApp ticket creation", () => {
  it("B2C: creates a ticket from the sub-menu and tells the customer its reference", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const s = await snapshot(t);

    expect(s.tickets).toHaveLength(1);
    const ticket = s.tickets[0];
    expect(ticket).toMatchObject({
      customerType: "b2c",
      status: "open",
      priority: "medium",
      category: "payment",
      source: "whatsapp",
      identityVerified: false,
      whatsappContactId: s.contacts[0]._id,
      conversationId: s.conversations[0]._id,
    });
    expect(ticket.referenceId).toMatch(/^TKT-\d{4}-00001$/);
    expect(ticket.description).toBe(DESCRIPTION);
    expect(ticket.searchText).toContain(ticket.referenceId.toLowerCase());

    expect(s.events.filter((e) => e.ticketId === ticket._id).map((e) => e.kind)).toContain("created");
    expect(s.audits.some((a) => a.action === "ticket.created" && a.entityId === ticket._id)).toBe(true);

    const outbound = s.messages.filter((m) => m.direction === "outbound").map((m) => m.body);
    expect(outbound).toContain(`Your ticket ${ticket.referenceId} has been created. Our team will reply here.`);
    expect(s.contacts[0]).toMatchObject({ botState: "menu", botData: {} });
  });

  it("B2B: the partner sub-menu sets the customer type without asking", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2b", category: "booking" });
    const s = await snapshot(t);
    expect(s.tickets).toHaveLength(1);
    expect(s.tickets[0]).toMatchObject({ customerType: "b2b", category: "booking", source: "whatsapp" });
  });

  it("main-menu entry asks for the type and honours the answer", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "main" });
    expect((await snapshot(t)).tickets[0].customerType).toBe("b2c");
  });

  it("one contact can raise several tickets, each with a unique reference", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    // The bot is back at the menu; raise two more from there.
    for (let i = 0; i < 2; i += 1) {
      await pick(t, "menu:ticket");
      await pick(t, "tc:b2b");
      await say(t, "skip");
      await pick(t, "tcat:other");
      await say(t, `${DESCRIPTION} (${i})`);
      await pick(t, "confirm:yes");
    }
    const refs = (await snapshot(t)).tickets.map((x) => x.referenceId);
    expect(refs).toHaveLength(3);
    expect(new Set(refs).size).toBe(3);
  });

  it("an unverified reference is kept as text but links nothing, and staff get a private note", async () => {
    const t = await readyBot();
    const cat = await makeCatalogue(t);
    const owner = await makeUser(t);
    const appId = await makeApplication(t, { owner, catalogue: cat, reference: "VD-2026-00042" });
    // Someone else's booking: a different phone number.
    await t.run(async (ctx) => ctx.db.patch(appId, { customerPhone: "+91 90000 11111" }));

    await raiseTicket(t, { via: "b2c", reference: "VD-2026-00042" });
    const s = await snapshot(t);
    const ticket = s.tickets[0];
    expect(ticket.bookingReference).toBe("VD-2026-00042");
    expect(ticket.applicationId).toBeUndefined();
    expect(ticket.userId).toBeUndefined();
    expect(ticket.partnerId).toBeUndefined();
    expect(ticket.identityVerified).toBe(false);

    const notes = s.messages.filter((m) => m.isInternal);
    expect(notes).toHaveLength(1);
    expect(notes[0].body).toContain("could not be verified");
    // Nothing customer-visible mentions it, and nothing was sent to WhatsApp about it.
    expect(s.messages.filter((m) => !m.isInternal).some((m) => m.body.includes("could not be verified"))).toBe(false);
    for (const [, init] of fetchMock.mock.calls) {
      expect(String(init?.body)).not.toContain("could not be verified");
    }
    // The preview shown in thread lists is not the note either.
    expect(s.conversations[0].lastMessagePreview ?? "").not.toContain("could not be verified");
  });

  it("a reference that does not exist behaves like an unverified one", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c", reference: "VD-2026-99999" });
    const s = await snapshot(t);
    expect(s.tickets[0]).toMatchObject({ bookingReference: "VD-2026-99999", identityVerified: false });
    expect(s.tickets[0].applicationId).toBeUndefined();
    expect(s.messages.filter((m) => m.isInternal)).toHaveLength(1);
  });

  it("a reference whose phone matches the sender is linked and verified", async () => {
    const t = await readyBot();
    const cat = await makeCatalogue(t);
    const owner = await makeUser(t);
    const appId = await makeApplication(t, { owner, catalogue: cat, reference: "VD-2026-00042" });
    await t.run(async (ctx) => ctx.db.patch(appId, { customerPhone: "+91 98765 43210" }));

    await raiseTicket(t, { via: "b2c", reference: "VD-2026-00042" });
    const s = await snapshot(t);
    expect(s.tickets[0]).toMatchObject({
      applicationId: appId,
      userId: owner.id,
      identityVerified: true,
      bookingReference: "VD-2026-00042",
    });
    expect(s.messages.filter((m) => m.isInternal)).toHaveLength(0);
  });

  it("a draft booking is never linked, even with a matching phone", async () => {
    const t = await readyBot();
    const cat = await makeCatalogue(t);
    const owner = await makeUser(t);
    const appId = await makeApplication(t, { owner, catalogue: cat, reference: "VD-2026-00043", status: "draft" });
    await t.run(async (ctx) => ctx.db.patch(appId, { customerPhone: "+91 98765 43210" }));
    await raiseTicket(t, { via: "b2c", reference: "VD-2026-00043" });
    const ticket = (await snapshot(t)).tickets[0];
    expect(ticket.applicationId).toBeUndefined();
    expect(ticket.identityVerified).toBe(false);
  });

  it("a duplicate webhook delivery of the confirm creates only one ticket", async () => {
    const t = await readyBot();
    await say(t, "Hi");
    await pick(t, "menu:b2c");
    await pick(t, "b2c:ticket");
    await say(t, "skip");
    await pick(t, "tcat:payment");
    await say(t, DESCRIPTION);

    const payload = messagesPayload([{ id: "wamid.CONFIRM_ONCE", button: "confirm:yes" }]);
    expect((await post(t, payload)).status).toBe(200);
    expect((await post(t, payload)).status).toBe(200);
    await settle(t);
    expect((await snapshot(t)).tickets).toHaveLength(1);
  });

  it("refuses a sixth ticket within the hour", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const contactId = (await snapshot(t)).contacts[0]._id;
    for (let i = 1; i < 5; i += 1) await insertTicket(t, contactId, i);
    expect((await snapshot(t)).tickets).toHaveLength(5);

    await pick(t, "menu:ticket");
    await pick(t, "tc:b2c");
    await say(t, "skip");
    await pick(t, "tcat:other");
    await say(t, DESCRIPTION);
    await pick(t, "confirm:yes");

    const s = await snapshot(t);
    expect(s.tickets).toHaveLength(5);
    const last = s.messages.filter((m) => m.direction === "outbound").map((m) => m.body);
    expect(last.some((b) => b.includes("already received several tickets"))).toBe(true);
  });

  it("notifies staff who hold ticket:view, once each, and not customers", async () => {
    const t = await readyBot();
    const support = await makeUser(t, { role: "support_agent" });
    const customer = await makeUser(t);
    await raiseTicket(t, { via: "b2c" });
    await settle(t);
    const s = await snapshot(t);
    const ticketId = s.tickets[0]._id;
    const mine = s.notifications.filter((n) => n.type === "ticket.created");
    expect(mine.map((n) => n.userId)).toContain(support.id);
    expect(mine.map((n) => n.userId)).not.toContain(customer.id);
    expect(mine.find((n) => n.userId === support.id)?.dedupeKey).toBe(`ticket:${ticketId}:created:staff:${support.id}`);
    expect(mine.find((n) => n.userId === support.id)?.link).toBe(`/admin/tickets/${ticketId}`);
  });

  it("a later customer message bumps an open ticket and logs a customer_message event", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const before = (await snapshot(t)).tickets[0];
    await new Promise((r) => setTimeout(r, 5));
    await say(t, "Hello again");
    const s = await snapshot(t);
    expect(s.tickets[0].lastActivityAt).toBeGreaterThan(before.lastActivityAt);
    expect(s.events.filter((e) => e.kind === "customer_message").length).toBeGreaterThanOrEqual(1);
  });
});

/* -------------------------------------------------------------------------- */
/*                                staff surface                               */
/* -------------------------------------------------------------------------- */

describe("supportTickets permissions", () => {
  async function seeded() {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    return { t, ticketId };
  }

  it("denies a customer and anonymous callers on every function", async () => {
    const { t, ticketId } = await seeded();
    const customer = await makeUser(t);
    const c = as(t, customer.clerkId);
    const paginationOpts = { numItems: 10, cursor: null };
    const calls: [string, () => Promise<unknown>][] = [
      ["listForAdmin", () => c.query(api.supportTickets.listForAdmin, { paginationOpts })],
      ["getForAdmin", () => c.query(api.supportTickets.getForAdmin, { ticketId })],
      ["stats", () => c.query(api.supportTickets.stats, {})],
      ["updateStatus", () => c.mutation(api.supportTickets.updateStatus, { ticketId, status: "resolved" })],
      ["updatePriority", () => c.mutation(api.supportTickets.updatePriority, { ticketId, priority: "high" })],
      ["assign", () => c.mutation(api.supportTickets.assign, { ticketId, staffId: null })],
      ["addInternalNote", () => c.mutation(api.supportTickets.addInternalNote, { ticketId, body: "x" })],
      ["replyViaWhatsApp", () => c.mutation(api.supportTickets.replyViaWhatsApp, { ticketId, body: "hi" })],
      [
        "createManual",
        () =>
          c.mutation(api.supportTickets.createManual, {
            customerType: "b2c",
            category: "other",
            description: "A long enough description",
          }),
      ],
    ];
    for (const [name, fn] of calls) {
      expect({ name, code: await codeOf(fn) }).toEqual({ name, code: "FORBIDDEN" });
    }
    expect(await codeOf(() => t.query(api.supportTickets.stats, {}))).not.toBeNull();
  });

  it("lets support view and manage but not assign; managers can assign", async () => {
    const { t, ticketId } = await seeded();
    const support = await makeUser(t, { role: "support_agent" });
    const manager = await makeUser(t, { role: "manager" });
    const s = as(t, support.clerkId);

    const list = await s.query(api.supportTickets.listForAdmin, { paginationOpts: { numItems: 10, cursor: null } });
    expect(list.page).toHaveLength(1);
    // The list never carries the free-text description.
    expect("description" in list.page[0]).toBe(false);
    expect((await s.query(api.supportTickets.getForAdmin, { ticketId }))?.ticket._id).toBe(ticketId);
    expect((await s.query(api.supportTickets.stats, {})).byStatus.open).toBe(1);

    await s.mutation(api.supportTickets.updatePriority, { ticketId, priority: "high" });
    await s.mutation(api.supportTickets.addInternalNote, { ticketId, body: "Looking into it" });
    expect(await codeOf(() => s.mutation(api.supportTickets.assign, { ticketId, staffId: support.id }))).toBe("FORBIDDEN");

    await as(t, manager.clerkId).mutation(api.supportTickets.assign, { ticketId, staffId: support.id });
    const detail = await s.query(api.supportTickets.getForAdmin, { ticketId });
    expect(detail?.ticket.assignedTo).toBe(support.id);
    expect(detail?.assigneeName).toBeTruthy();
  });

  it("filters the list by status, type, priority, assignee and search", async () => {
    const { t, ticketId } = await seeded();
    const manager = await makeUser(t, { role: "manager" });
    const m = as(t, manager.clerkId);
    const page = { numItems: 10, cursor: null };
    await m.mutation(api.supportTickets.assign, { ticketId, staffId: manager.id });
    await m.mutation(api.supportTickets.updatePriority, { ticketId, priority: "urgent" });
    const ref = (await snapshot(t)).tickets[0].referenceId;

    const count = async (args: Record<string, unknown>) =>
      (await m.query(api.supportTickets.listForAdmin, { paginationOpts: page, ...args })).page.length;
    expect(await count({ status: "open" })).toBe(1);
    expect(await count({ status: "closed" })).toBe(0);
    expect(await count({ customerType: "b2c" })).toBe(1);
    expect(await count({ customerType: "b2b" })).toBe(0);
    expect(await count({ priority: "urgent" })).toBe(1);
    expect(await count({ priority: "low" })).toBe(0);
    expect(await count({ assignedTo: "me" })).toBe(1);
    expect(await count({ assignedTo: manager.id })).toBe(1);
    expect(await count({ search: ref })).toBe(1);
    expect(await count({ search: "zzzznomatch" })).toBe(0);
  });
});

describe("ticket workflow", () => {
  it("assign, resolve and reopen write events and audit rows", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    const manager = await makeUser(t, { role: "manager" });
    const agent = await makeUser(t, { role: "support_agent" });
    const m = as(t, manager.clerkId);

    await m.mutation(api.supportTickets.assign, { ticketId, staffId: agent.id });
    await m.mutation(api.supportTickets.updateStatus, { ticketId, status: "resolved" });
    let s = await snapshot(t);
    expect(s.tickets[0].status).toBe("resolved");
    expect(s.tickets[0].resolvedAt).toBeTypeOf("number");

    await m.mutation(api.supportTickets.updateStatus, { ticketId, status: "open" });
    s = await snapshot(t);
    expect(s.tickets[0].status).toBe("open");
    expect(s.tickets[0].resolvedAt).toBeUndefined();

    const kinds = s.events.filter((e) => e.ticketId === ticketId).map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(["created", "assigned", "status_changed", "reopened"]));
    const actions = s.audits.filter((a) => a.entityId === ticketId).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["ticket.created", "ticket.assigned", "ticket.status_changed"]));
    expect(actions.filter((a) => a === "ticket.status_changed")).toHaveLength(2);

    // The assignee was told.
    await settle(t);
    expect((await snapshot(t)).notifications.some((n) => n.type === "ticket.assigned" && n.userId === agent.id)).toBe(true);
  });

  it("closing then reopening works, and an invalid move is refused", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);

    await agent.mutation(api.supportTickets.updateStatus, { ticketId, status: "closed" });
    expect((await snapshot(t)).tickets[0].closedAt).toBeTypeOf("number");
    expect(await codeOf(() => agent.mutation(api.supportTickets.updateStatus, { ticketId, status: "in_progress" }))).toBe(
      "INVALID_TRANSITION",
    );
    expect(await codeOf(() => agent.mutation(api.supportTickets.updateStatus, { ticketId, status: "closed" }))).toBe("VALIDATION");
    await agent.mutation(api.supportTickets.updateStatus, { ticketId, status: "open" });
    const reopened = (await snapshot(t)).tickets[0];
    expect(reopened.status).toBe("open");
    expect(reopened.closedAt).toBeUndefined();
  });

  it("assign refuses someone who is not active staff", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    const manager = as(t, (await makeUser(t, { role: "manager" })).clerkId);
    const customer = await makeUser(t);
    expect(await codeOf(() => manager.mutation(api.supportTickets.assign, { ticketId, staffId: customer.id }))).toBe("VALIDATION");
    const inactive = await makeUser(t, { role: "support_agent", profileActive: false });
    expect(await codeOf(() => manager.mutation(api.supportTickets.assign, { ticketId, staffId: inactive.id }))).toBe("VALIDATION");
  });

  it("a reply inside the window is sent, moves open to in_progress and is logged", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);

    const { messageId } = await agent.mutation(api.supportTickets.replyViaWhatsApp, { ticketId, body: "We are on it" });
    expect(messageId).toBeTruthy();
    await settle(t);
    const s = await snapshot(t);
    expect(s.messages.find((m) => m.body === "We are on it")).toMatchObject({
      authorRole: "staff",
      direction: "outbound",
      isInternal: false,
    });
    expect(s.tickets[0].status).toBe("in_progress");
    expect(s.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["replied", "status_changed"]));
    expect(s.audits.some((a) => a.action === "ticket.replied")).toBe(true);
  });

  it("a reply outside the 24-hour window is refused with WINDOW_CLOSED and nothing is stored or sent", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const s0 = await snapshot(t);
    const ticketId = s0.tickets[0]._id;
    await t.run(async (ctx) =>
      ctx.db.patch(s0.contacts[0]._id, { lastInboundAt: Date.now() - 25 * 60 * 60 * 1000 }),
    );
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);

    // The detail view already carries the reason, so the composer can start disabled.
    const detail = await agent.query(api.supportTickets.getForAdmin, { ticketId });
    expect(detail?.replyBlocked?.code).toBe("WINDOW_CLOSED");

    const before = fetchMock.mock.calls.length;
    expect(await codeOf(() => agent.mutation(api.supportTickets.replyViaWhatsApp, { ticketId, body: "Are you there?" }))).toBe(
      "WINDOW_CLOSED",
    );
    await settle(t);
    expect(fetchMock.mock.calls.length).toBe(before);
    const s = await snapshot(t);
    expect(s.messages.some((m) => m.body === "Are you there?")).toBe(false);
    expect(s.tickets[0].status).toBe("open");
    expect(s.events.some((e) => e.kind === "replied")).toBe(false);
  });

  it("a reply to an opted-out contact is refused with OPTED_OUT", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const s0 = await snapshot(t);
    await t.run(async (ctx) => ctx.db.patch(s0.contacts[0]._id, { optedOut: true }));
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);
    expect(
      await codeOf(() => agent.mutation(api.supportTickets.replyViaWhatsApp, { ticketId: s0.tickets[0]._id, body: "Hello" })),
    ).toBe("OPTED_OUT");
  });

  it("internal notes are staff-only: never queued to WhatsApp and never a customer-visible message", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);
    const before = fetchMock.mock.calls.length;

    await agent.mutation(api.supportTickets.addInternalNote, { ticketId, body: "SECRET staff-only remark" });
    await settle(t);

    // Nothing went to Meta.
    expect(fetchMock.mock.calls.length).toBe(before);
    for (const [, init] of fetchMock.mock.calls) {
      expect(String(init?.body)).not.toContain("SECRET staff-only remark");
    }

    const s = await snapshot(t);
    // On the conversation it exists only as an internal row, outside the preview and counters.
    const rows = s.messages.filter((m) => m.body.includes("SECRET staff-only remark"));
    expect(rows).toHaveLength(1);
    expect(rows[0].isInternal).toBe(true);
    expect(s.conversations[0].lastMessagePreview ?? "").not.toContain("SECRET");
    // The customer-facing view of the thread (non-internal rows) never contains it.
    expect(s.messages.filter((m) => !m.isInternal).some((m) => m.body.includes("SECRET"))).toBe(false);
    // On the ticket it is a "note" event.
    expect(s.events.find((e) => e.kind === "note")?.summary).toBe("SECRET staff-only remark");
    // The audit row records that a note was added, not what it said.
    const audit = s.audits.find((a) => a.action === "ticket.note_added");
    expect(audit).toBeDefined();
    expect(JSON.stringify(audit)).not.toContain("SECRET");
  });
});

describe("manual tickets", () => {
  it("staff can log a ticket from a phone call, linking a booking and an existing chat", async () => {
    const t = await readyBot();
    await say(t, "Hi"); // creates the contact + conversation for USER_WA
    const cat = await makeCatalogue(t);
    const owner = await makeUser(t);
    const appId = await makeApplication(t, { owner, catalogue: cat, reference: "VD-2026-00077" });
    const agent = await makeUser(t, { role: "support_agent" });

    const { ticketId, referenceId } = await as(t, agent.clerkId).mutation(api.supportTickets.createManual, {
      customerType: "b2c",
      category: "booking",
      description: "Caller says the appointment date is wrong",
      bookingReference: "vd-2026-00077",
      customerPhone: "+91 98765 43210",
      priority: "high",
    });
    expect(referenceId).toMatch(/^TKT-\d{4}-\d{5}$/);

    const s = await snapshot(t);
    const ticket = s.tickets.find((x) => x._id === ticketId)!;
    expect(ticket).toMatchObject({
      source: "admin",
      priority: "high",
      applicationId: appId,
      userId: owner.id,
      // Staff typed the reference; nobody proved the caller owns it.
      identityVerified: false,
      whatsappContactId: s.contacts[0]._id,
      conversationId: s.conversations[0]._id,
    });
    expect(s.audits.some((a) => a.action === "ticket.created" && a.entityId === ticketId)).toBe(true);
  });

  it("validates category, description and booking reference", async () => {
    const t = await readyBot();
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);
    const base = { customerType: "b2c" as const, category: "other", description: "A long enough description" };
    expect(await codeOf(() => agent.mutation(api.supportTickets.createManual, { ...base, category: "nope" }))).toBe("VALIDATION");
    expect(await codeOf(() => agent.mutation(api.supportTickets.createManual, { ...base, description: "short" }))).toBe("VALIDATION");
    expect(await codeOf(() => agent.mutation(api.supportTickets.createManual, { ...base, bookingReference: "ABC" }))).toBe("VALIDATION");
    expect(await codeOf(() => agent.mutation(api.supportTickets.createManual, { ...base, bookingReference: "VD-2026-99999" }))).toBe(
      "VALIDATION",
    );
  });

  it("a manual ticket without a chat cannot be replied to by WhatsApp", async () => {
    const t = await readyBot();
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);
    const { ticketId } = await agent.mutation(api.supportTickets.createManual, {
      customerType: "b2b",
      category: "other",
      description: "Partner called about their portal login",
    });
    expect(await codeOf(() => agent.mutation(api.supportTickets.replyViaWhatsApp, { ticketId, body: "Hello" }))).toBe("NO_CONVERSATION");
    const detail = await agent.query(api.supportTickets.getForAdmin, { ticketId });
    expect(detail?.conversation).toBeNull();
    expect(detail?.messages).toEqual([]);
  });
});

describe("getForAdmin", () => {
  it("returns the thread (with internal notes), events and the verified booking summary", async () => {
    const t = await readyBot();
    const cat = await makeCatalogue(t);
    const owner = await makeUser(t);
    const appId = await makeApplication(t, { owner, catalogue: cat, reference: "VD-2026-00042" });
    await t.run(async (ctx) => ctx.db.patch(appId, { customerPhone: "+91 98765 43210" }));
    await raiseTicket(t, { via: "b2c", reference: "VD-2026-00042" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);
    await agent.mutation(api.supportTickets.addInternalNote, { ticketId, body: "Checked the booking" });

    const detail = await agent.query(api.supportTickets.getForAdmin, { ticketId });
    expect(detail?.application).toMatchObject({ _id: appId, referenceId: "VD-2026-00042" });
    expect(detail?.contact?.waId).toBe(USER_WA);
    expect(detail?.messages.some((m) => m.isInternal)).toBe(true);
    expect(detail?.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["created", "note"]));
    expect(detail?.replyBlocked).toBeNull();
  });

  it("returns null for a ticket that does not exist", async () => {
    const t = await readyBot();
    await raiseTicket(t, { via: "b2c" });
    const ticketId = (await snapshot(t)).tickets[0]._id;
    await t.run(async (ctx) => ctx.db.delete(ticketId));
    const agent = as(t, (await makeUser(t, { role: "support_agent" })).clerkId);
    expect(await agent.query(api.supportTickets.getForAdmin, { ticketId })).toBeNull();
  });
});
