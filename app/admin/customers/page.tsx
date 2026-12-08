"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { usePaginatedQuery } from "convex/react";
import type { ColumnDef } from "@tanstack/react-table";
import { Search, Users, X } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { ToneBadge } from "@/components/shared/status-badge";
import { DataTable, CursorPagination } from "@/components/tables/data-table";
import { useDebounce } from "@/hooks/use-debounce";
import { formatDate, formatPhone, formatRelative } from "@/lib/helpers/format";

type CustomerRow = Doc<"users"> & {
  partnerLinks: {
    partnerCustomerId: string;
    partnerId: string | null;
    partnerName: string | null;
    isArchived: boolean;
  }[];
};

type TypeFilter = "" | "b2c" | "b2b";

const selectClass =
  "flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand";

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  suspended: "Suspended",
  deleted: "Deleted",
};

export default function AdminCustomersPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"active" | "suspended" | "deleted" | "">("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [type, setType] = useState<TypeFilter>("");
  const debouncedSearch = useDebounce(search);

  const { results: loaded, status: pageStatus, loadMore } = usePaginatedQuery(
    api.users.listCustomers,
    {
      search: debouncedSearch.trim() || undefined,
      status: status || undefined,
      sort,
    },
    { initialNumItems: 25 },
  );

  // Whether a partner holds the customer is a join, not an index on the user
  // row, so the type filter narrows the pages already loaded.
  const results = useMemo(
    () =>
      type === ""
        ? loaded
        : loaded.filter((row) =>
            type === "b2b" ? row.partnerLinks.length > 0 : row.partnerLinks.length === 0,
          ),
    [loaded, type],
  );

  const columns = useMemo<ColumnDef<CustomerRow>[]>(
    () => [
      {
        accessorKey: "fullName",
        header: "Customer",
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate font-medium">{row.original.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">{row.original.email}</p>
          </div>
        ),
      },
      {
        id: "type",
        header: "Type",
        cell: ({ row }) => {
          const links = row.original.partnerLinks;
          if (links.length === 0) return <ToneBadge label="B2C" tone="info" size="sm" />;
          const names = links.map((link) => link.partnerName).filter(Boolean);
          return (
            <div className="min-w-0 space-y-1">
              <ToneBadge label="B2B" tone="progress" size="sm" />
              <p className="max-w-40 truncate text-xs text-muted-foreground">
                {names.length > 0 ? names.join(", ") : "Partner customer"}
              </p>
            </div>
          );
        },
      },
      {
        id: "phone",
        header: "Phone",
        cell: ({ row }) => (
          <span className="text-muted-foreground">{formatPhone(row.original.phone)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {STATUS_LABELS[row.original.status] ?? row.original.status}
          </span>
        ),
      },
      {
        accessorKey: "applicationCount",
        header: "Applications",
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.applicationCount}</span>
        ),
      },
      {
        id: "lastActiveAt",
        header: "Last active",
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {row.original.lastActiveAt
              ? formatRelative(row.original.lastActiveAt)
              : "Never"}
          </span>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Joined",
        cell: ({ row }) => (
          <span className="text-muted-foreground">{formatDate(row.original.createdAt)}</span>
        ),
      },
    ],
    [],
  );

  const hasFilters = !!search || !!status || sort !== "newest" || !!type;

  function resetFilters() {
    setSearch("");
    setStatus("");
    setSort("newest");
    setType("");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Everyone VisaDrive serves: direct (B2C) customers and the travellers partner agencies book for (B2B)."
      />

      <Card>
        <CardContent className="p-4">
          <DataTable
            columns={columns}
            data={results}
            isLoading={pageStatus === "LoadingFirstPage"}
            onRowClick={(row) => router.push(`/admin/customers/${row._id}`)}
            getRowId={(row) => row._id}
            emptyIcon={Users}
            emptyTitle={hasFilters ? "No customers match" : "No customers yet"}
            emptyDescription={
              hasFilters
                ? "Try clearing one or more filters to see more results."
                : "Customers appear here the first time they sign in."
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
                    placeholder="Search by name"
                    className="pl-9"
                    aria-label="Search customers"
                  />
                </div>

                <select
                  value={status}
                  onChange={(event) =>
                    setStatus(
                      event.target.value as "active" | "suspended" | "deleted" | "",
                    )
                  }
                  className={selectClass}
                  aria-label="Filter by account status"
                >
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="deleted">Deleted</option>
                </select>

                <select
                  value={type}
                  onChange={(event) => setType(event.target.value as TypeFilter)}
                  className={selectClass}
                  aria-label="Filter by customer type"
                >
                  <option value="">All types</option>
                  <option value="b2c">B2C (direct)</option>
                  <option value="b2b">B2B (via a partner)</option>
                </select>

                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value as "newest" | "oldest")}
                  className={selectClass}
                  aria-label="Sort customers"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>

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
                loadedCount={results.length}
                status={pageStatus}
                onLoadMore={loadMore}
                label="customers"
              />
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
