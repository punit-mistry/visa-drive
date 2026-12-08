import type { FunctionReturnType } from "convex/server";

import { api } from "@/convex/_generated/api";

/** Shapes the ticket backend returns, derived so the UI cannot drift from it. */

export type TicketListItem = FunctionReturnType<
  typeof api.supportTickets.listForAdmin
>["page"][number];

export type TicketDetail = NonNullable<
  FunctionReturnType<typeof api.supportTickets.getForAdmin>
>;

export type TicketStats = FunctionReturnType<typeof api.supportTickets.stats>;

export type StaffMember = NonNullable<
  FunctionReturnType<typeof api.users.listStaff>
>[number];
