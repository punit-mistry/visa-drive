"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  TICKET_PRIORITIES,
  TICKET_PRIORITY_CONFIG,
  TICKET_STATUS_CONFIG,
  TICKET_STATUS_TRANSITIONS,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/constants/tickets";
import { friendlyError } from "@/lib/helpers/error-messages";
import { cn } from "@/lib/utils";

import type { StaffMember, TicketDetail } from "./types";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand disabled:cursor-not-allowed disabled:opacity-60";

/** Moving to one of these asks for confirmation first. */
const CONFIRMED_STATUSES: readonly TicketStatus[] = ["resolved", "closed"];

/**
 * Status, priority and assignee, plus Resolve / Reopen. The server re-checks
 * every permission and every transition; `canManage` / `canAssign` only decide
 * what is offered.
 */
export function TicketControls({
  ticket,
  assigneeName,
  canManage,
  canAssign,
  staff,
}: {
  ticket: TicketDetail["ticket"];
  assigneeName: string | null;
  canManage: boolean;
  canAssign: boolean;
  staff: StaffMember[] | undefined;
}) {
  const updateStatus = useMutation(api.supportTickets.updateStatus);
  const updatePriority = useMutation(api.supportTickets.updatePriority);
  const assign = useMutation(api.supportTickets.assign);

  const [busy, setBusy] = useState<"status" | "priority" | "assign" | null>(null);
  const [pendingStatus, setPendingStatus] = useState<TicketStatus | null>(null);

  const isActive =
    ticket.status === "open" ||
    ticket.status === "in_progress" ||
    ticket.status === "waiting_for_customer";
  const reachable = TICKET_STATUS_TRANSITIONS[ticket.status];

  async function applyStatus(status: TicketStatus) {
    setBusy("status");
    try {
      await updateStatus({ ticketId: ticket._id, status });
      toast.success(
        status === "open" && !isActive
          ? "Ticket reopened."
          : `Ticket marked ${TICKET_STATUS_CONFIG[status].label.toLowerCase()}.`,
      );
    } catch (error) {
      toast.error(friendlyError(error, "Could not change the status."));
    } finally {
      setBusy(null);
    }
  }

  function requestStatus(status: TicketStatus) {
    if (CONFIRMED_STATUSES.includes(status)) setPendingStatus(status);
    else void applyStatus(status);
  }

  async function handlePriority(priority: TicketPriority) {
    setBusy("priority");
    try {
      await updatePriority({ ticketId: ticket._id, priority });
      toast.success("Priority updated.");
    } catch (error) {
      toast.error(friendlyError(error, "Could not change the priority."));
    } finally {
      setBusy(null);
    }
  }

  async function handleAssign(staffId: string) {
    setBusy("assign");
    try {
      await assign({
        ticketId: ticket._id,
        staffId: staffId ? (staffId as Id<"users">) : null,
      });
      toast.success(staffId ? "Ticket assigned." : "Ticket unassigned.");
    } catch (error) {
      toast.error(friendlyError(error, "Could not change the assignment."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="ticket-status">Status</Label>
          <select
            id="ticket-status"
            value={ticket.status}
            disabled={!canManage || busy === "status"}
            onChange={(event) => requestStatus(event.target.value as TicketStatus)}
            className={selectClass}
          >
            <option value={ticket.status}>{TICKET_STATUS_CONFIG[ticket.status].label}</option>
            {reachable.map((value) => (
              <option key={value} value={value}>
                {TICKET_STATUS_CONFIG[value].label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ticket-priority">Priority</Label>
          <select
            id="ticket-priority"
            value={ticket.priority}
            disabled={!canManage || busy === "priority"}
            onChange={(event) => void handlePriority(event.target.value as TicketPriority)}
            className={selectClass}
          >
            {TICKET_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {TICKET_PRIORITY_CONFIG[value].label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ticket-assignee">Assigned to</Label>
          {canAssign ? (
            <select
              id="ticket-assignee"
              value={ticket.assignedTo ?? ""}
              disabled={busy === "assign"}
              onChange={(event) => void handleAssign(event.target.value)}
              className={selectClass}
            >
              <option value="">Unassigned</option>
              {(staff ?? []).map((member) => (
                <option key={member._id} value={member._id}>
                  {member.fullName}
                </option>
              ))}
              {/* Keep the current assignee selectable while the roster loads. */}
              {ticket.assignedTo && !(staff ?? []).some((m) => m._id === ticket.assignedTo) && (
                <option value={ticket.assignedTo}>{assigneeName ?? "Current assignee"}</option>
              )}
            </select>
          ) : (
            <p
              className={cn(selectClass, "items-center bg-muted/40 text-muted-foreground")}
              title="Assigning tickets needs the ticket:assign permission (managers and above)."
            >
              {assigneeName ?? "Unassigned"}
            </p>
          )}
        </div>
      </div>

      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          {isActive ? (
            <Button
              size="sm"
              disabled={busy === "status"}
              onClick={() => setPendingStatus("resolved")}
            >
              {busy === "status" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden />
              )}
              Resolve
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy === "status"}
              onClick={() => void applyStatus("open")}
            >
              {busy === "status" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <RotateCcw className="size-4" aria-hidden />
              )}
              Reopen
            </Button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={pendingStatus !== null}
        onOpenChange={(open) => {
          if (!open) setPendingStatus(null);
        }}
        title={pendingStatus === "closed" ? "Close this ticket?" : "Resolve this ticket?"}
        description={
          pendingStatus === "closed"
            ? "A closed ticket is finished. You can still reopen it later."
            : "Mark the problem as solved. The customer is not messaged automatically, and you can reopen the ticket later."
        }
        confirmLabel={pendingStatus === "closed" ? "Close ticket" : "Resolve ticket"}
        onConfirm={async () => {
          if (pendingStatus) await applyStatus(pendingStatus);
        }}
      />
    </div>
  );
}
