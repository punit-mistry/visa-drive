/**
 * Appointment-date rules, shared by the Convex mutations and the booking UI so
 * both sides agree on what a valid preference list is.
 *
 * A "date" here is a calendar day in India, stored as the epoch millisecond of
 * its midnight in IST (UTC+05:30, no daylight saving). Everything is pure and
 * takes `now` as a parameter so it is testable and safe to run on the client.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const MIN_PREFERRED_DATES = 1;
export const MAX_PREFERRED_DATES = 15;
export const MAX_UNAVAILABLE_DATES = 60;
export const MAX_YEARS_AHEAD = 2;
export const MIN_REJECTION_NOTE_LENGTH = 5;

/** Midnight (IST) at the start of the IST calendar day containing `ms`. */
export function istMidnight(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/** Midnight (IST) of the day after `now` — the earliest bookable date. */
export function earliestAppointmentDate(now: number = Date.now()): number {
  return istMidnight(now) + DAY_MS;
}

/** Last bookable date: the same IST calendar day, two years on. */
export function latestAppointmentDate(now: number = Date.now()): number {
  const today = new Date(istMidnight(now) + IST_OFFSET_MS);
  const target = Date.UTC(
    today.getUTCFullYear() + MAX_YEARS_AHEAD,
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  return target - IST_OFFSET_MS;
}

export interface AppointmentDateProblem {
  code:
    | "INVALID_DATE"
    | "DATE_IN_PAST"
    | "DATE_TOO_FAR"
    | "NO_PREFERRED_DATES"
    | "TOO_MANY_PREFERRED_DATES"
    | "TOO_MANY_UNAVAILABLE_DATES"
    | "DATE_CONFLICT"
    | "DATE_UNAVAILABLE";
  message: string;
}

/** Normalise to IST midnight, drop duplicates, sort ascending. */
export function normaliseDates(dates: number[]): number[] | null {
  const out = new Set<number>();
  for (const value of dates) {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    out.add(istMidnight(value));
  }
  return [...out].sort((a, b) => a - b);
}

/** Check one already-normalised date against the bookable window. */
export function checkDateWindow(
  date: number,
  now: number = Date.now(),
): AppointmentDateProblem | null {
  if (date < earliestAppointmentDate(now)) {
    return {
      code: "DATE_IN_PAST",
      message: "Appointment dates must be after today.",
    };
  }
  if (date > latestAppointmentDate(now)) {
    return {
      code: "DATE_TOO_FAR",
      message: `Appointment dates can be at most ${MAX_YEARS_AHEAD} years ahead.`,
    };
  }
  return null;
}

export type AppointmentPreferencesResult =
  | { ok: true; preferredDates: number[]; unavailableDates: number[] }
  | { ok: false; problem: AppointmentDateProblem };

/**
 * Validate and normalise a preferred / unavailable pair.
 *
 * `confirmedDate` is only passed while an appointment is actually confirmed; a
 * preference may not silently equal the date staff already locked in.
 */
export function validateAppointmentPreferences(input: {
  preferredDates: number[];
  unavailableDates: number[];
  now?: number;
  confirmedDate?: number;
  /** Staff may clear the preferred list; applicants may not. */
  allowEmptyPreferred?: boolean;
}): AppointmentPreferencesResult {
  const now = input.now ?? Date.now();
  const preferred = normaliseDates(input.preferredDates);
  const unavailable = normaliseDates(input.unavailableDates);

  if (!preferred || !unavailable) {
    return {
      ok: false,
      problem: { code: "INVALID_DATE", message: "One of the dates is not valid." },
    };
  }

  if (preferred.length < MIN_PREFERRED_DATES && !input.allowEmptyPreferred) {
    return {
      ok: false,
      problem: {
        code: "NO_PREFERRED_DATES",
        message: "Choose at least one preferred appointment date.",
      },
    };
  }
  if (preferred.length > MAX_PREFERRED_DATES) {
    return {
      ok: false,
      problem: {
        code: "TOO_MANY_PREFERRED_DATES",
        message: `Choose at most ${MAX_PREFERRED_DATES} preferred dates.`,
      },
    };
  }
  if (unavailable.length > MAX_UNAVAILABLE_DATES) {
    return {
      ok: false,
      problem: {
        code: "TOO_MANY_UNAVAILABLE_DATES",
        message: `Mark at most ${MAX_UNAVAILABLE_DATES} dates as unavailable.`,
      },
    };
  }

  for (const date of [...preferred, ...unavailable]) {
    const problem = checkDateWindow(date, now);
    if (problem) return { ok: false, problem };
  }

  const unavailableSet = new Set(unavailable);
  if (preferred.some((d) => unavailableSet.has(d))) {
    return {
      ok: false,
      problem: {
        code: "DATE_CONFLICT",
        message: "A date cannot be both preferred and unavailable.",
      },
    };
  }

  if (input.confirmedDate !== undefined && preferred.includes(input.confirmedDate)) {
    return {
      ok: false,
      problem: {
        code: "DATE_CONFLICT",
        message: "That date is already the confirmed appointment date.",
      },
    };
  }

  return { ok: true, preferredDates: preferred, unavailableDates: unavailable };
}
