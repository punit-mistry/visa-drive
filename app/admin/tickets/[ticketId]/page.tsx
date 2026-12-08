"use client";

import { useParams } from "next/navigation";
import { useQuery } from "convex/react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { TicketPriorityBadge, TicketStatusBadge } from "@/components/shared/status-badge";
import { DetailSkeleton, ErrorState, NoAccessState } from "@/components/shared/states";
import {
  TicketNoteComposer,
  TicketTimeline,
} from "@/components/admin/tickets/ticket-activity";
import { TicketControls } from "@/components/admin/tickets/ticket-controls";
import { TicketDetails } from "@/components/admin/tickets/ticket-details";
import { TicketThread } from "@/components/admin/tickets/ticket-thread";
import { useCurrentUser } from "@/hooks/use-current-user";
import { PERMISSIONS } from "@/lib/constants/roles";
import { TICKET_CUSTOMER_TYPE_LABELS } from "@/lib/constants/tickets";

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default function AdminTicketPage() {
  const ticketId = param(useParams().ticketId) as Id<"supportTickets">;
  const { can, isLoading: userLoading } = useCurrentUser();
  const canView = can(PERMISSIONS.TICKET_VIEW);
  const canManage = can(PERMISSIONS.TICKET_MANAGE);
  const canAssign = can(PERMISSIONS.TICKET_ASSIGN);
  const canViewStaff = can(PERMISSIONS.STAFF_VIEW);

  // Nothing is asked for until the permission is known: a refused query throws
  // out of `useQuery` and would take the whole route down.
  const detail = useQuery(api.supportTickets.getForAdmin, canView ? { ticketId } : "skip");
  // The roster is manager-only, so only ask for it when assigning is possible.
  const staff = useQuery(
    api.users.listStaff,
    canView && canAssign && canViewStaff ? {} : "skip",
  );

  if (userLoading) return <DetailSkeleton />;
  if (!canView) {
    return (
      <NoAccessState description="Support tickets are available to support agents and above. Ask an administrator if you need them." />
    );
  }
  if (detail === undefined) return <DetailSkeleton />;
  if (detail === null) {
    return (
      <ErrorState
        title="Ticket not found"
        description="This ticket does not exist, or it has been removed."
      />
    );
  }

  const { ticket } = detail;

  return (
    <div className="space-y-6">
      <PageHeader
        title={ticket.referenceId}
        description={ticket.subject}
        breadcrumbs={[
          { label: "Tickets", href: "/admin/tickets" },
          { label: ticket.referenceId },
        ]}
        actions={
          <>
            <span className="text-xs text-muted-foreground">
              {TICKET_CUSTOMER_TYPE_LABELS[ticket.customerType]}
            </span>
            <TicketStatusBadge status={ticket.status} />
            <TicketPriorityBadge priority={ticket.priority} />
          </>
        }
      />

      <Card>
        <CardContent className="p-4">
          <TicketControls
            ticket={ticket}
            assigneeName={detail.assigneeName}
            canManage={canManage}
            canAssign={canAssign}
            staff={staff}
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <TicketThread key={ticket._id} detail={detail} canManage={canManage} />
          <TicketTimeline events={detail.events} />
        </div>
        <div className="space-y-6">
          <TicketDetails detail={detail} />
          <TicketNoteComposer ticketId={ticket._id} canManage={canManage} />
        </div>
      </div>
    </div>
  );
}
