"use client";

import * as React from "react";
import { CalendarCheck, ChevronLeft, ChevronRight, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/helpers/format";
import {
  MAX_PREFERRED_DATES,
  MAX_UNAVAILABLE_DATES,
  earliestAppointmentDate,
  latestAppointmentDate,
} from "@/lib/helpers/appointment-dates";

/**
 * Multi-select appointment calendar.
 *
 * Every date in and out of this component is the epoch millisecond of an IST
 * (UTC+05:30) midnight, the same unit the Convex mutation stores. The grid is
 * built from that arithmetic directly rather than from browser-local `Date`
 * objects, so a customer travelling in another time zone picks the same
 * calendar day the server will read.
 *
 * Reusable: it owns no persistence. Pass the two lists and an `onChange`.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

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

function monthIndex(ms: number): number {
  const { y, m } = toYmd(ms);
  return y * 12 + m;
}

function monthLabel(index: number): string {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(Math.floor(index / 12), index % 12, 1)));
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
  const reactId = React.useId();
  const [clock] = React.useState(() => now ?? Date.now());
  const earliest = earliestAppointmentDate(clock);
  const latest = latestAppointmentDate(clock);
  const firstMonth = monthIndex(earliest);
  const lastMonth = monthIndex(latest);

  const [mode, setMode] = React.useState<Mode>("preferred");
  const [hint, setHint] = React.useState<string | null>(null);
  const [focusDate, setFocusDate] = React.useState<number>(
    () => preferredDates[0] ?? earliest,
  );
  const [view, setView] = React.useState<number>(() =>
    monthIndex(preferredDates[0] ?? earliest),
  );
  const gridRef = React.useRef<HTMLDivElement>(null);
  const shouldFocusRef = React.useRef(false);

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

  // Cells for the visible month, padded to whole weeks.
  const cells = React.useMemo(() => {
    const y = Math.floor(view / 12);
    const m = view % 12;
    const lead = new Date(Date.UTC(y, m, 1)).getUTCDay();
    const total = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const out: (number | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= total; d++) out.push(fromYmd(y, m, d));
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [view]);

  // Move DOM focus only after a keyboard move, never on first render.
  React.useEffect(() => {
    if (!shouldFocusRef.current) return;
    shouldFocusRef.current = false;
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`[data-date="${focusDate}"]`)
      ?.focus();
  }, [focusDate, view]);

  function toggle(date: number) {
    if (disabled || !isSelectable(date)) return;
    setFocusDate(date);

    const nextPreferred = new Set(preferredSet);
    const nextUnavailable = new Set(unavailableSet);
    const label = formatDate(date, "medium");

    if (mode === "preferred") {
      if (nextPreferred.has(date)) {
        nextPreferred.delete(date);
        setHint(null);
      } else {
        if (nextPreferred.size >= MAX_PREFERRED_DATES) {
          setHint(`You can choose up to ${MAX_PREFERRED_DATES} preferred dates.`);
          return;
        }
        if (nextUnavailable.delete(date)) {
          setHint(`${label} moved from unavailable to preferred.`);
        } else {
          setHint(null);
        }
        nextPreferred.add(date);
      }
    } else if (nextUnavailable.has(date)) {
      nextUnavailable.delete(date);
      setHint(null);
    } else {
      if (nextUnavailable.size >= MAX_UNAVAILABLE_DATES) {
        setHint(`You can mark up to ${MAX_UNAVAILABLE_DATES} dates as unavailable.`);
        return;
      }
      if (nextPreferred.delete(date)) {
        setHint(`${label} moved from preferred to unavailable.`);
      } else {
        setHint(null);
      }
      nextUnavailable.add(date);
    }

    onChange({
      preferredDates: [...nextPreferred].sort((a, b) => a - b),
      unavailableDates: [...nextUnavailable].sort((a, b) => a - b),
    });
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

  function moveFocus(target: number) {
    // Keep the focused day inside the bookable window.
    const clamped = Math.min(Math.max(target, earliest), latest);
    shouldFocusRef.current = true;
    setFocusDate(clamped);
    setView(monthIndex(clamped));
  }

  function onKeyDown(event: React.KeyboardEvent, date: number) {
    const { y, m, d } = toYmd(date);
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        moveFocus(fromYmd(y, m, d - 1));
        break;
      case "ArrowRight":
        event.preventDefault();
        moveFocus(fromYmd(y, m, d + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        moveFocus(fromYmd(y, m, d - 7));
        break;
      case "ArrowDown":
        event.preventDefault();
        moveFocus(fromYmd(y, m, d + 7));
        break;
      case "PageUp":
        event.preventDefault();
        moveFocus(fromYmd(y, m - 1, d));
        break;
      case "PageDown":
        event.preventDefault();
        moveFocus(fromYmd(y, m + 1, d));
        break;
      case "Home":
        event.preventDefault();
        moveFocus(fromYmd(y, m, 1));
        break;
      case "End":
        event.preventDefault();
        moveFocus(fromYmd(y, m + 1, 0));
        break;
      default:
    }
  }

  function changeMonth(delta: number) {
    const next = Math.min(Math.max(view + delta, firstMonth), lastMonth);
    setView(next);
    // Keep one tabbable day inside the month on screen.
    const { d } = toYmd(focusDate);
    const y = Math.floor(next / 12);
    const m = next % 12;
    const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const candidate = fromYmd(y, m, Math.min(d, daysInMonth));
    setFocusDate(Math.min(Math.max(candidate, earliest), latest));
  }

  const focusInView = monthIndex(focusDate) === view;
  // The roving tab stop: the focused day, or the first selectable day in view.
  const tabStop = focusInView
    ? focusDate
    : (cells.find((c): c is number => c !== null && isSelectable(c)) ?? null);

  const modeOptions: { value: Mode; label: string; count: string }[] = [
    {
      value: "preferred",
      label: "Preferred",
      count: `${preferredDates.length}/${MAX_PREFERRED_DATES}`,
    },
    {
      value: "unavailable",
      label: "Unavailable",
      count: `${unavailableDates.length}/${MAX_UNAVAILABLE_DATES}`,
    },
  ];

  return (
    <div className={cn("space-y-4", className)}>
      <div
        role="radiogroup"
        aria-label="What are you marking?"
        className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1"
      >
        {modeOptions.map((option) => {
          const active = mode === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => {
                setMode(option.value);
                setHint(null);
              }}
              className={cn(
                "focus-brand flex flex-col items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:flex-row sm:justify-center sm:gap-2",
                active
                  ? option.value === "preferred"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-card text-foreground shadow-sm ring-1 ring-border"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{option.label}</span>
              <span className="text-xs font-normal tabular-nums opacity-80">
                {option.count}
              </span>
            </button>
          );
        })}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        {mode === "preferred"
          ? "Tap the days you would like your appointment on. Add as many as suit you, the more the better."
          : "Tap the days you cannot do. We will avoid them when we confirm."}
      </p>

      <div className="rounded-2xl border border-border bg-card p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => changeMonth(-1)}
            disabled={view <= firstMonth}
            aria-label="Previous month"
            className="focus-brand flex size-9 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <p
            id={`${reactId}-month`}
            aria-live="polite"
            className="text-sm font-semibold tracking-tight"
          >
            {monthLabel(view)}
          </p>
          <button
            type="button"
            onClick={() => changeMonth(1)}
            disabled={view >= lastMonth}
            aria-label="Next month"
            className="focus-brand flex size-9 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>

        <div
          ref={gridRef}
          role="grid"
          aria-labelledby={`${reactId}-month`}
          className="grid grid-cols-7 gap-1"
        >
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              role="columnheader"
              className="pb-1 text-center text-[11px] font-medium text-muted-foreground"
            >
              {day}
            </div>
          ))}

          {cells.map((date, index) => {
            if (date === null) return <div key={`blank-${index}`} role="gridcell" />;

            const isConfirmed = date === confirmedDate;
            const isPreferred = preferredSet.has(date);
            const isUnavailable = unavailableSet.has(date);
            const selectable = isSelectable(date) && !disabled;
            const stateLabel = isConfirmed
              ? "confirmed appointment"
              : isPreferred
                ? "preferred"
                : isUnavailable
                  ? "unavailable"
                  : !isSelectable(date)
                    ? "not available to book"
                    : "";

            return (
              <div key={date} role="gridcell" className="flex justify-center">
                <button
                  type="button"
                  data-date={date}
                  tabIndex={date === tabStop ? 0 : -1}
                  disabled={!selectable && !isConfirmed && !isPreferred && !isUnavailable}
                  aria-disabled={!selectable || undefined}
                  aria-pressed={isPreferred || isUnavailable ? true : undefined}
                  aria-label={`${formatDate(date, "long")}${stateLabel ? `, ${stateLabel}` : ""}`}
                  onClick={() => toggle(date)}
                  onKeyDown={(event) => onKeyDown(event, date)}
                  onFocus={() => setFocusDate(date)}
                  className={cn(
                    "focus-brand relative flex aspect-square w-full max-w-11 items-center justify-center rounded-lg text-sm tabular-nums transition-colors",
                    isConfirmed &&
                      "bg-navy font-semibold text-white ring-2 ring-navy/30 ring-offset-1 ring-offset-card",
                    !isConfirmed &&
                      isPreferred &&
                      "bg-primary font-semibold text-primary-foreground",
                    !isConfirmed &&
                      !isPreferred &&
                      isUnavailable &&
                      "border border-border bg-muted text-muted-foreground line-through decoration-muted-foreground/60",
                    !isConfirmed &&
                      !isPreferred &&
                      !isUnavailable &&
                      (selectable
                        ? "text-foreground hover:bg-surface"
                        : "text-muted-foreground/50"),
                    !selectable && "cursor-not-allowed",
                  )}
                >
                  {toYmd(date).d}
                </button>
              </div>
            );
          })}
        </div>

        <ul className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border pt-3 text-[11px] text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span className="size-3 rounded bg-primary" aria-hidden />
            Preferred
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-3 rounded border border-border bg-muted" aria-hidden />
            Unavailable
          </li>
          {confirmedDate != null && (
            <li className="flex items-center gap-1.5">
              <span className="size-3 rounded bg-navy" aria-hidden />
              Confirmed
            </li>
          )}
        </ul>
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

      <div className="grid gap-4 sm:grid-cols-2">
        <DateChips
          title="Preferred dates"
          count={`${preferredDates.length} of ${MAX_PREFERRED_DATES}`}
          empty="No preferred dates yet. Choose at least one."
          dates={preferredDates}
          tone="preferred"
          disabled={disabled}
          onRemove={(date) => remove("preferred", date)}
        />
        <DateChips
          title="Unavailable dates"
          count={`${unavailableDates.length} of ${MAX_UNAVAILABLE_DATES}`}
          empty="None. Optional."
          dates={unavailableDates}
          tone="unavailable"
          disabled={disabled}
          onRemove={(date) => remove("unavailable", date)}
        />
      </div>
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
                className="focus-brand flex size-5 items-center justify-center rounded-full transition-colors hover:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-40"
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
