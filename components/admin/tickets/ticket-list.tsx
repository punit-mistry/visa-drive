"use client";

import Link from "next/link";
import { Inbox } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/states";
import {
  TicketPriorityBadge,
  TicketStatusBadge,
  ToneBadge,
} from "@/components/shared/status-badge";
import { CursorPagination } from "@/components/tables/data-table";
import {
  TICKET_CUSTOMER_TYPE_LABELS,
  ticketCategoryLabel,
} from "@/lib/constants/tickets";
import { formatRelative } from "@/lib/helpers/format";

import type { TicketListItem } from "./types";

/**
 * The ticket queue. A list of links rather than a table: the reference, the
 * subject and who owns it are what an agent scans for; everything else is on
 * the ticket page.
 */
export function TicketList({
  items,
  isLoading,
  hasFilters,
  onClearFilters,
  pageStatus,
  onLoadMore,
}: {
  items: TicketListItem[];
  isLoading: boolean;
  hasFilters: boolean;
  onClearFilters: () => void;
  pageStatus: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  onLoadMore: (count: number) => void;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2" aria-busy aria-label="Loading tickets">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="space-y-2 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="h-4 w-1/4 rounded bg-accent" />
              <div className="h-4 w-20 rounded bg-accent" />
            </div>
            <div className="h-3 w-3/5 rounded bg-accent" />
          </div>
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title={hasFilters ? "No tickets match" : "No tickets yet"}
        description={
          hasFilters
            ? "Try clearing a filter or the search to see the rest of the queue."
            : "Tickets appear here when a customer or partner raises one on WhatsApp, or when you log one yourself."
        }
        action={
          hasFilters ? (
            <Button variant="outline" size="sm" onClick={onClearFilters}>
              Clear filters
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {items.map((ticket) => (
          <li key={ticket._id}>
            <Link
              href={`/admin/tickets/${ticket._id}`}
              className="block rounded-xl border border-border bg-card p-4 transition-colors hover:border-brand/30 hover:bg-surface focus-brand"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                    {ticket.referenceId}
                    <span className="text-xs font-normal text-muted-foreground">
                      {TICKET_CUSTOMER_TYPE_LABELS[ticket.customerType]} ·{" "}
                      {ticketCategoryLabel(ticket.category)}
                    </span>
                  </p>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">{ticket.subject}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatRelative(ticket.lastActivityAt)}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <TicketStatusBadge status={ticket.status} size="sm" />
                <TicketPriorityBadge priority={ticket.priority} size="sm" />
                {ticket.identityVerified ? (
                  <ToneBadge label="Verified" tone="success" size="sm" withDot={false} />
                ) : (
                  <ToneBadge label="Unverified" tone="neutral" size="sm" withDot={false} />
                )}
                {ticket.bookingReference && (
                  <span className="text-xs text-muted-foreground">{ticket.bookingReference}</span>
                )}
                <span className="ml-auto text-xs text-muted-foreground">
                  {ticket.assigneeName ? `Assigned to ${ticket.assigneeName}` : "Unassigned"}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <CursorPagination
          loadedCount={items.length}
          status={pageStatus}
          onLoadMore={onLoadMore}
          label="tickets"
        />
      </div>
    </div>
  );
}
