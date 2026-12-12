"use client";

import * as React from "react";
import { CalendarCheck, ChevronDown, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Calendar } from "@/components/ui/calendar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { formatDate } from "@/lib/helpers/format";
import {
  MAX_PREFERRED_DATES,
  MAX_UNAVAILABLE_DATES,
  earliestAppointmentDate,
  latestAppointmentDate,
} from "@/lib/helpers/appointment-dates";

/**
 * Inline multi-select appointment calendar (shadcn Calendar) with removable
 * date chips and a collapsible "Dates you can't make" calendar.
 *
 * Every date in and out of this component is the epoch millisecond of an IST
 * (UTC+05:30) midnight, the same unit the Convex mutation stores. The calendar
 * works in browser-local days; they are converted at the boundary so a customer
 * travelling in another time zone picks the same calendar day the server will
 * read.
 *
 * Reusable: it owns no persistence. Pass the two lists and an `onChange`.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

type Mode = "preferred" | "unavailable";

interface Ymd {
  y: number;
  m: number;
  d: number;
}

function toYmd(ms: number): Ymd {
  const date = new Date(ms + IST_OFFSET_MS);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth(), d: date.getUTCDate() };
}

/** IST midnight of a (possibly overflowing) calendar day. */
function fromYmd(y: number, m: number, d: number): number {
  return Date.UTC(y, m, d) - IST_OFFSET_MS;
}

/** A browser-local Date on the same calendar day as an IST midnight. */
function toLocalDay(ms: number): Date {
  const { y, m, d } = toYmd(ms);
  return new Date(y, m, d);
}

/** The IST midnight of a browser-local calendar day. */
function fromLocalDay(date: Date): number {
  return fromYmd(date.getFullYear(), date.getMonth(), date.getDate());
}

export interface AppointmentDatePickerChange {
  preferredDates: number[];
  unavailableDates: number[];
}

export interface AppointmentDatePickerProps {
  preferredDates: number[];
  unavailableDates: number[];
  onChange: (next: AppointmentDatePickerChange) => void;
  /** A date staff already fixed: shown distinctly and never selectable. */
  confirmedDate?: number | null;
  disabled?: boolean;
  /** Test seam; defaults to the current time. */
  now?: number;
  className?: string;
}

export function AppointmentDatePicker({
  preferredDates,
  unavailableDates,
  onChange,
  confirmedDate,
  disabled = false,
  now,
  className,
}: AppointmentDatePickerProps) {
  const [clock] = React.useState(() => now ?? Date.now());
  const earliest = earliestAppointmentDate(clock);
  const latest = latestAppointmentDate(clock);
  const [hint, setHint] = React.useState<string | null>(null);
  const [showUnavailable, setShowUnavailable] = React.useState(
    () => unavailableDates.length > 0,
  );

  const preferredSet = React.useMemo(() => new Set(preferredDates), [preferredDates]);
  const unavailableSet = React.useMemo(
    () => new Set(unavailableDates),
    [unavailableDates],
  );

  const isSelectable = React.useCallback(
    (date: number) =>
      date >= earliest && date <= latest && date !== (confirmedDate ?? -1),
    [earliest, latest, confirmedDate],
  );

  const startMonth = React.useMemo(() => {
    const { y, m } = toYmd(earliest);
    return new Date(y, m, 1);
  }, [earliest]);
  const endMonth = React.useMemo(() => {
    const { y, m } = toYmd(latest);
    return new Date(y, m, 1);
  }, [latest]);
  const defaultMonth = React.useMemo(() => {
    const { y, m } = toYmd(preferredDates[0] ?? earliest);
    return new Date(y, m, 1);
    // Only the month the calendar opens on; later picks must not move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSelect(list: Mode, days: Date[] | undefined) {
    if (disabled) return;
    const next = (days ?? []).map(fromLocalDay).filter(isSelectable);
    const max = list === "preferred" ? MAX_PREFERRED_DATES : MAX_UNAVAILABLE_DATES;
    if (next.length > max) {
      setHint(
        list === "preferred"
          ? `You can choose up to ${MAX_PREFERRED_DATES} preferred dates.`
          : `You can mark up to ${MAX_UNAVAILABLE_DATES} dates as unavailable.`,
      );
      return;
    }
    setHint(null);
    const sorted = [...new Set(next)].sort((a, b) => a - b);
    onChange(
      list === "preferred"
        ? { preferredDates: sorted, unavailableDates }
        : { preferredDates, unavailableDates: sorted },
    );
  }

  function remove(list: Mode, date: number) {
    if (disabled) return;
    setHint(null);
    onChange({
      preferredDates:
        list === "preferred"
          ? preferredDates.filter((d) => d !== date)
          : preferredDates,
      unavailableDates:
        list === "unavailable"
          ? unavailableDates.filter((d) => d !== date)
          : unavailableDates,
    });
  }

  const calendarProps = {
    startMonth,
    endMonth,
    defaultMonth,
    className: "mx-auto [--cell-size:--spacing(10)] sm:[--cell-size:--spacing(11)]",
  };

  return (
    <div className={cn("space-y-4", className)}>
      <div className="rounded-2xl border border-border bg-card p-2 sm:p-4">
        <Calendar
          {...calendarProps}
          mode="multiple"
          showOutsideDays={false}
          selected={preferredDates.map(toLocalDay)}
          onSelect={(days) => handleSelect("preferred", days)}
          disabled={(day) => {
            const ms = fromLocalDay(day);
            return disabled || !isSelectable(ms) || unavailableSet.has(ms);
          }}
          aria-label="Preferred appointment dates"
        />
        <p className="border-t border-border px-2 pt-3 text-xs text-muted-foreground">
          Tap the days that suit you. The more you pick, the sooner we can book.
        </p>
      </div>

      <p
        role="status"
        aria-live="polite"
        className={cn("min-h-4 text-xs", hint ? "text-warning" : "sr-only")}
      >
        {hint ?? ""}
      </p>

      {confirmedDate != null && (
        <p className="flex items-center gap-2 rounded-xl border border-navy/20 bg-navy/10 px-3 py-2 text-sm text-navy dark:text-blue-300">
          <CalendarCheck className="size-4 shrink-0" aria-hidden />
          Confirmed for {formatDate(confirmedDate, "long")}
        </p>
      )}

      <DateChips
        title="Preferred dates"
        count={`${preferredDates.length} of ${MAX_PREFERRED_DATES}`}
        empty="No dates yet. Choose at least one."
        dates={preferredDates}
        tone="preferred"
        disabled={disabled}
        onRemove={(date) => remove("preferred", date)}
      />

      <Collapsible open={showUnavailable} onOpenChange={setShowUnavailable}>
        <CollapsibleTrigger className="focus-brand group flex w-full items-center justify-between rounded-lg py-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <span>
            Dates you can&apos;t make
            {unavailableDates.length > 0 && (
              <span className="ml-1.5 tabular-nums">({unavailableDates.length})</span>
            )}
          </span>
          <ChevronDown
            className="size-4 transition-transform group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-3 space-y-3">
          <div className="rounded-2xl border border-border bg-surface p-2 sm:p-4">
            <Calendar
              {...calendarProps}
              mode="multiple"
              showOutsideDays={false}
              selected={unavailableDates.map(toLocalDay)}
              onSelect={(days) => handleSelect("unavailable", days)}
              disabled={(day) => {
                const ms = fromLocalDay(day);
                return disabled || !isSelectable(ms) || preferredSet.has(ms);
              }}
              aria-label="Dates you cannot make"
            />
          </div>
          <DateChips
            title="Unavailable dates"
            count={`${unavailableDates.length} of ${MAX_UNAVAILABLE_DATES}`}
            empty="None. Optional."
            dates={unavailableDates}
            tone="unavailable"
            disabled={disabled}
            onRemove={(date) => remove("unavailable", date)}
          />
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

function DateChips({
  title,
  count,
  empty,
  dates,
  tone,
  disabled,
  onRemove,
}: {
  title: string;
  count: string;
  empty: string;
  dates: number[];
  tone: Mode;
  disabled: boolean;
  onRemove: (date: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-eyebrow">{title}</p>
        <p className="text-xs tabular-nums text-muted-foreground">{count}</p>
      </div>
      {dates.length === 0 ? (
        <p className="text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {dates.map((date) => (
            <li
              key={date}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border py-1 pr-1 pl-2.5 text-xs font-medium",
                tone === "preferred"
                  ? "border-brand/25 bg-brand-tint text-brand-deep dark:text-red-300"
                  : "border-border bg-muted text-muted-foreground",
              )}
            >
              {formatDate(date, "medium")}
              <button
                type="button"
                disabled={disabled}
                onClick={() => onRemove(date)}
                aria-label={`Remove ${formatDate(date, "long")} from ${title.toLowerCase()}`}
                className="focus-brand flex size-6 items-center justify-center rounded-full transition-colors hover:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
