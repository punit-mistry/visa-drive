"use client";

import { useEffect, useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Clock, Inbox, LifeBuoy, Loader, Search, UserX, X } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard, StatGrid } from "@/components/shared/stat-card";
import { NoAccessState, StatCardSkeleton } from "@/components/shared/states";
import { TicketList } from "@/components/admin/tickets/ticket-list";
import { useCurrentUser } from "@/hooks/use-current-user";
import { PERMISSIONS } from "@/lib/constants/roles";
import {
  TICKET_PRIORITIES,
  TICKET_PRIORITY_CONFIG,
  TICKET_STATUSES,
  TICKET_STATUS_CONFIG,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/constants/tickets";
import { cn } from "@/lib/utils";

const DESCRIPTION =
  "Support tickets raised by customers and B2B partners on WhatsApp, or logged by the team. Open one to reply, add a note, assign it and resolve it.";

const selectClass =
  "flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand";

type Tab = "all" | "b2c" | "b2b";

export default function AdminTicketsPage() {
  const { can, isLoading: userLoading } = useCurrentUser();
  const canView = can(PERMISSIONS.TICKET_VIEW);

  const [tab, setTab] = useState<Tab>("all");
  const [status, setStatus] = useState<TicketStatus | "">("");
  const [priority, setPriority] = useState<TicketPriority | "">("");
  const [mine, setMine] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  // Debounce so every keystroke is not a new search query.
  useEffect(() => {
    const handle = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const stats = useQuery(api.supportTickets.stats, canView ? {} : "skip");
  const { results, status: listStatus, loadMore } = usePaginatedQuery(
    api.supportTickets.listForAdmin,
    canView
      ? {
          status: status || undefined,
          customerType: tab === "all" ? undefined : tab,
          priority: priority || undefined,
          assignedTo: mine ? "me" : undefined,
          search: search || undefined,
        }
      : "skip",
    { initialNumItems: 25 },
  );

  if (userLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Tickets" description={DESCRIPTION} />
        <StatCardSkeleton count={4} />
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Tickets" description={DESCRIPTION} />
        <NoAccessState description="Support tickets are available to support agents and above. Ask an administrator if you need them." />
      </div>
    );
  }

  const hasFilters = tab !== "all" || !!status || !!priority || mine || !!search;

  function clearFilters() {
    setTab("all");
    setStatus("");
    setPriority("");
    setMine(false);
    setSearchInput("");
    setSearch("");
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Tickets" description={DESCRIPTION} />

      {stats ? (
        <StatGrid columns={4}>
          <StatCard
            label="Open"
            value={stats.capped ? `${stats.byStatus.open}+` : stats.byStatus.open}
            icon={Inbox}
            hint="Waiting for a first response"
          />
          <StatCard
            label="In progress"
            value={stats.byStatus.in_progress}
            icon={Loader}
            hint="Being worked on"
          />
          <StatCard
            label="Waiting for customer"
            value={stats.byStatus.waiting_for_customer}
            icon={Clock}
            hint="We are waiting for a reply"
          />
          <StatCard
            label="Unassigned"
            value={stats.unassigned}
            icon={UserX}
            hint={`${stats.assignedToMe} assigned to you · ${stats.urgent} urgent`}
          />
        </StatGrid>
      ) : (
        <StatCardSkeleton count={4} />
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="b2c">
              B2C{stats ? ` (${stats.byCustomerType.b2c})` : ""}
            </TabsTrigger>
            <TabsTrigger value="b2b">
              B2B{stats ? ` (${stats.byCustomerType.b2b})` : ""}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search reference or subject"
              aria-label="Search tickets"
              className="h-9 w-56 pl-8"
            />
          </div>

          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as TicketStatus | "")}
            className={selectClass}
            aria-label="Filter tickets by status"
          >
            <option value="">All statuses</option>
            {TICKET_STATUSES.map((value) => (
              <option key={value} value={value}>
                {TICKET_STATUS_CONFIG[value].label}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(event) => setPriority(event.target.value as TicketPriority | "")}
            className={selectClass}
            aria-label="Filter tickets by priority"
          >
            <option value="">All priorities</option>
            {TICKET_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {TICKET_PRIORITY_CONFIG[value].label}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={mine}
              onChange={(event) => setMine(event.target.checked)}
              className={cn("size-4 rounded border-input")}
            />
            Assigned to me
          </label>

          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="text-muted-foreground">
              <X className="size-3.5" aria-hidden />
              Clear
            </Button>
          )}
        </div>
      </div>

      {search && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <LifeBuoy className="size-3.5" aria-hidden />
          Search matches the ticket reference, booking reference and subject.
        </p>
      )}

      <TicketList
        items={results}
        isLoading={listStatus === "LoadingFirstPage"}
        hasFilters={hasFilters}
        onClearFilters={clearFilters}
        pageStatus={listStatus}
        onLoadMore={loadMore}
      />
    </div>
  );
}
