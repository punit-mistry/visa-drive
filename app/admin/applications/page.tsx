"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { usePaginatedQuery } from "convex/react";
import type { ColumnDef } from "@tanstack/react-table";
import { FileText, Handshake, Search, X } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import {
  AppointmentStatusBadge,
  ApplicationStatusBadge,
  PaymentStatusBadge,
} from "@/components/shared/status-badge";
import { DataTable, CursorPagination } from "@/components/tables/data-table";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useDebounce } from "@/hooks/use-debounce";
import { formatDate } from "@/lib/helpers/format";
import { PERMISSIONS } from "@/lib/constants/roles";
import { formatMoney } from "@/lib/helpers/pricing";
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_CONFIG,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_CONFIG,
  type AppointmentStatusValue,
  type ApplicationStatus,
  type PaymentStatusValue,
} from "@/lib/constants/statuses";

type AdminApplicationRow = Doc<"applications"> & {
  assignedAgentName: string | null;
  partnerName: string | null;
};

type AppointmentFilter = "" | AppointmentStatusValue;

/** "" for drafts and for bookings that predate appointment-first booking. */
function appointmentState(row: AdminApplicationRow): AppointmentFilter {
  if (row.isDraft || !row.appointment) return "";
  return row.appointment.status;
}

const selectClass =
  "flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand";

export default function AdminApplicationsPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ApplicationStatus | "">("");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusValue | "">("");
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [appointment, setAppointment] = useState<AppointmentFilter>("");
  const [partnerId, setPartnerId] = useState("");
  const debouncedSearch = useDebounce(search);
  const { can } = useCurrentUser();
  const canViewPartners = can(PERMISSIONS.PARTNER_VIEW);

  const { results: loaded, status: pageStatus, loadMore } = usePaginatedQuery(
    api.applications.listForAdmin,
    {
      search: debouncedSearch.trim() || undefined,
      status: status || undefined,
      paymentStatus: paymentStatus || undefined,
      partnerId:
        canViewPartners && partnerId ? (partnerId as Id<"partners">) : undefined,
      includeDrafts,
      sort: "newest",
    },
    { initialNumItems: 25 },
  );

  // Only the people who can see partners get the picker, and only they run
  // this query: a refused query would otherwise throw during render.
  const { results: partners } = usePaginatedQuery(
    api.partners.listForAdmin,
    canViewPartners ? {} : "skip",
    { initialNumItems: 100 },
  );

  // The appointment state is not indexed, so this narrows the rows already
  // loaded; "Load more" brings in further pages that are filtered the same way.
  const results = useMemo(
    () =>
      appointment
        ? loaded.filter((row) => appointmentState(row) === appointment)
        : loaded,
    [loaded, appointment],
  );

  const columns = useMemo<ColumnDef<AdminApplicationRow>[]>(
    () => [
      {
        accessorKey: "referenceId",
        header: "Reference",
        cell: ({ row }) => (
          <div className="min-w-0 space-y-1">
            <span className="font-medium tabular-nums">{row.original.referenceId}</span>
            {row.original.partnerId && (
              <Badge
                variant="outline"
                className="flex max-w-40 gap-1 px-1.5 py-0 text-[11px]"
                title={`B2B booking via ${row.original.partnerName ?? "partner"}`}
              >
                <Handshake aria-hidden />
                <span className="font-semibold">B2B</span>
                {row.original.partnerName && (
                  <span className="truncate font-normal text-muted-foreground">
                    · {row.original.partnerName}
                  </span>
                )}
              </Badge>
            )}
          </div>
        ),
      },
      {
        accessorKey: "customerName",
        header: "Customer",
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate font-medium">{row.original.customerName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {row.original.customerEmail}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "visaProductName",
        header: "Service",
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate">{row.original.visaProductName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {row.original.destinationName}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <ApplicationStatusBadge status={row.original.status as ApplicationStatus} size="sm" />
        ),
      },
      {
        accessorKey: "paymentStatus",
        header: "Payment",
        cell: ({ row }) => (
          <PaymentStatusBadge
            status={row.original.paymentStatus as PaymentStatusValue}
            size="sm"
          />
        ),
      },
      {
        id: "appointment",
        header: "Appointment",
        cell: ({ row }) => {
          const state = appointmentState(row.original);
          if (state === "") return <span className="text-muted-foreground">—</span>;
          const date = row.original.appointment?.confirmedDate;
          return (
            <div className="min-w-0">
              <AppointmentStatusBadge status={state} size="sm" />
              {state === "confirmed" && date !== undefined && (
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  {formatDate(date)}
                </p>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "travellerCount",
        header: "Travellers",
        cell: ({ row }) => <span className="tabular-nums">{row.original.travellerCount}</span>,
      },
      {
        id: "total",
        header: "Total",
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatMoney(row.original.pricing.total, row.original.pricing.currency)}
          </span>
        ),
      },
      {
        id: "agent",
        header: "Agent",
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {row.original.assignedAgentName ?? "Unassigned"}
          </span>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Created",
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
    ],
    [],
  );

  const hasFilters =
    !!search ||
    !!status ||
    !!paymentStatus ||
    includeDrafts ||
    !!appointment ||
    !!partnerId;

  function resetFilters() {
    setSearch("");
    setStatus("");
    setPaymentStatus("");
    setIncludeDrafts(false);
    setAppointment("");
    setPartnerId("");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Applications"
        description="Every visa application, draft and submitted, across all customers."
      />

      <Card>
        <CardContent className="p-4">
          <DataTable
            columns={columns}
            data={results}
            isLoading={pageStatus === "LoadingFirstPage"}
            onRowClick={(row) => router.push(`/admin/applications/${row._id}`)}
            getRowId={(row) => row._id}
            emptyIcon={FileText}
            emptyTitle={hasFilters ? "No applications match" : "No applications yet"}
            emptyDescription={
              hasFilters
                ? "Try clearing one or more filters to see more results."
                : "Applications will appear here as customers submit them."
            }
            emptyAction={
              hasFilters ? (
                <Button variant="outline" onClick={resetFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
            toolbar={
              <>
                <div className="relative w-full max-w-xs">
                  <Search
                    className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search customer or reference"
                    className="pl-9"
                    aria-label="Search applications"
                  />
                </div>

                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value as ApplicationStatus | "")}
                  className={selectClass}
                  aria-label="Filter by application status"
                >
                  <option value="">All statuses</option>
                  {APPLICATION_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {APPLICATION_STATUS_CONFIG[value].label}
                    </option>
                  ))}
                </select>

                <select
                  value={paymentStatus}
                  onChange={(event) =>
                    setPaymentStatus(event.target.value as PaymentStatusValue | "")
                  }
                  className={selectClass}
                  aria-label="Filter by payment status"
                >
                  <option value="">All payments</option>
                  {PAYMENT_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {PAYMENT_STATUS_CONFIG[value].label}
                    </option>
                  ))}
                </select>

                <select
                  value={appointment}
                  onChange={(event) => setAppointment(event.target.value as AppointmentFilter)}
                  className={selectClass}
                  aria-label="Filter by appointment"
                >
                  <option value="">All appointments</option>
                  <option value="awaiting_confirmation">Awaiting confirmation</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="cancelled">Cancelled</option>
                </select>

                {canViewPartners && (
                  <select
                    value={partnerId}
                    onChange={(event) => setPartnerId(event.target.value)}
                    className={selectClass}
                    aria-label="Filter by partner"
                  >
                    <option value="">All bookings</option>
                    {partners.map((partner) => (
                      <option key={partner._id} value={partner._id}>
                        B2B · {partner.agencyName}
                      </option>
                    ))}
                  </select>
                )}

                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={includeDrafts}
                    onChange={(event) => setIncludeDrafts(event.target.checked)}
                    className="size-4 rounded border-input"
                  />
                  Include drafts
                </label>

                {hasFilters && (
                  <Button variant="ghost" size="sm" onClick={resetFilters}>
                    <X className="size-3.5" aria-hidden />
                    Clear
                  </Button>
                )}
              </>
            }
            pagination={
              <CursorPagination
                loadedCount={results.length}                status={pageStatus}
                onLoadMore={loadMore}
                label="applications"
              />
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
