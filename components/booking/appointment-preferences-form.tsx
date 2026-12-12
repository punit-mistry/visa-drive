"use client";

import * as React from "react";
import { CheckCircle2, Loader2, Lock, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ActionBar } from "@/components/booking/action-bar";
import { AppointmentDatePicker } from "@/components/booking/appointment-date-picker";
import {
  VisaRejectionQuestion,
  validateVisaRejection,
  type VisaRejectionValue,
} from "@/components/booking/visa-rejection-question";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { validateAppointmentPreferences } from "@/lib/helpers/appointment-dates";
import { convexErrorData, friendlyError } from "@/lib/helpers/error-messages";

export interface AppointmentPreferencesValues {
  preferredDates: number[];
  unavailableDates: number[];
  /** Only present when `includeRejection` is on. */
  hasPreviousVisaRejection?: boolean;
  previousVisaRejectionNote?: string;
}

export interface AppointmentPreferencesInitial {
  preferredDates: number[];
  unavailableDates: number[];
  hasPreviousVisaRejection?: boolean | null;
  previousVisaRejectionNote?: string | null;
}

export const APPOINTMENT_LOCKED_MESSAGE =
  "Your appointment is confirmed. Contact VisaDrive to change dates.";

/** Plain-language copy for the codes `setAppointmentPreferences` can throw. */
const ERROR_COPY: Record<string, string> = {
  APPOINTMENT_LOCKED: APPOINTMENT_LOCKED_MESSAGE,
  DATE_CONFLICT: "A date cannot be both preferred and unavailable.",
  DATE_IN_PAST: "Appointment dates must be tomorrow or later.",
  NO_PREFERRED_DATES: "Choose at least one preferred appointment date.",
  REJECTION_NOTE_REQUIRED: "Tell us briefly about the previous visa rejection.",
};

function serverMessage(error: unknown): { code?: string; message: string } {
  const code = convexErrorData(error)?.code;
  if (code && ERROR_COPY[code]) return { code, message: ERROR_COPY[code] };
  return { code, message: friendlyError(error, "Could not save your dates.") };
}

export interface AppointmentPreferencesFormProps {
  initial: AppointmentPreferencesInitial;
  /** Persist the values. Throw to surface an error; the form maps the code. */
  onSave: (values: AppointmentPreferencesValues) => Promise<unknown>;
  /** Called after a successful save (e.g. to advance a wizard). */
  onSaved?: (values: AppointmentPreferencesValues) => void;
  /** Reports unsaved edits, so a parent can guard navigation. */
  onDirtyChange?: (dirty: boolean) => void;
  confirmedDate?: number | null;
  /** True when the appointment is confirmed or the booking is otherwise locked. */
  locked?: boolean;
  /** Overrides the default locked explanation. */
  lockedReason?: string;
  /** Show the "ever been refused a visa?" question. Default true. */
  includeRejection?: boolean;
  saveLabel?: string;
  /** Rendered to the left of the save button (e.g. a wizard Back button). */
  secondaryAction?: React.ReactNode;
  /** Pin the action row to the bottom of the viewport on mobile. Default false. */
  pinnedActions?: boolean;
  className?: string;
}

export function AppointmentPreferencesForm({
  initial,
  onSave,
  onSaved,
  onDirtyChange,
  confirmedDate,
  locked = false,
  lockedReason,
  includeRejection = true,
  saveLabel = "Save dates",
  secondaryAction,
  pinnedActions = false,
  className,
}: AppointmentPreferencesFormProps) {
  const toState = React.useCallback(
    (source: AppointmentPreferencesInitial) => ({
      preferredDates: source.preferredDates,
      unavailableDates: source.unavailableDates,
      rejection: {
        hasRejection: source.hasPreviousVisaRejection ?? null,
        note: source.previousVisaRejectionNote ?? "",
      } as VisaRejectionValue,
    }),
    [],
  );

  const [values, setValues] = React.useState(() => toState(initial));
  const [baseline, setBaseline] = React.useState(() => JSON.stringify(toState(initial)));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showErrors, setShowErrors] = React.useState(false);
  const [serverLocked, setServerLocked] = React.useState(false);

  const isLocked = locked || serverLocked;
  const dirty = JSON.stringify(values) !== baseline;

  useUnsavedChanges(dirty && !isLocked);
  React.useEffect(() => {
    onDirtyChange?.(dirty && !isLocked);
  }, [dirty, isLocked, onDirtyChange]);

  // Live check on the dates, so the message is there before Save is pressed.
  const dateCheck = React.useMemo(
    () =>
      validateAppointmentPreferences({
        preferredDates: values.preferredDates,
        unavailableDates: values.unavailableDates,
        confirmedDate: confirmedDate ?? undefined,
      }),
    [values.preferredDates, values.unavailableDates, confirmedDate],
  );
  const dateProblem = !dateCheck.ok ? dateCheck.problem.message : null;
  const rejectionProblem = includeRejection ? validateVisaRejection(values.rejection) : null;

  async function save() {
    setShowErrors(true);
    setError(null);
    if (dateProblem) {
      setError(dateProblem);
      return;
    }
    if (rejectionProblem) {
      setError(rejectionProblem.message);
      return;
    }

    const payload: AppointmentPreferencesValues = {
      preferredDates: values.preferredDates,
      unavailableDates: values.unavailableDates,
      ...(includeRejection
        ? {
            hasPreviousVisaRejection: values.rejection.hasRejection === true,
            previousVisaRejectionNote:
              values.rejection.hasRejection === true
                ? values.rejection.note.trim()
                : undefined,
          }
        : {}),
    };

    setSaving(true);
    try {
      await onSave(payload);
      setBaseline(JSON.stringify(values));
      setShowErrors(false);
      toast.success("Dates saved.");
      onSaved?.(payload);
    } catch (caught) {
      const { code, message } = serverMessage(caught);
      if (code === "APPOINTMENT_LOCKED") setServerLocked(true);
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={className}>
      {isLocked && (
        <div
          role="status"
          className="mb-4 flex items-start gap-3 rounded-xl border border-navy/20 bg-navy/10 p-4 text-sm text-navy dark:text-blue-300"
        >
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{lockedReason ?? APPOINTMENT_LOCKED_MESSAGE}</p>
        </div>
      )}

      <div className="space-y-6">
        <AppointmentDatePicker
          preferredDates={values.preferredDates}
          unavailableDates={values.unavailableDates}
          confirmedDate={confirmedDate}
          disabled={isLocked || saving}
          onChange={(next) => {
            setError(null);
            setValues((current) => ({ ...current, ...next }));
          }}
        />

        {(dateProblem && (showErrors || values.preferredDates.length > 0)) && (
          <p role="alert" className="text-xs text-destructive">
            {dateProblem}
          </p>
        )}

        {includeRejection && (
          <div className="rounded-xl border border-border bg-surface p-4">
            <VisaRejectionQuestion
              value={values.rejection}
              onChange={(rejection) => {
                setError(null);
                setValues((current) => ({ ...current, rejection }));
              }}
              disabled={isLocked || saving}
              showErrors={showErrors}
            />
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}

        {!isLocked && (
          <ActionBar pinned={pinnedActions}>
            <div>{secondaryAction}</div>
            <div className="flex items-center gap-3">
              {dirty ? (
                <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                  <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                  Unsaved changes
                </span>
              ) : (
                <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                  <CheckCircle2 className="size-3.5 text-success" aria-hidden />
                  Saved
                </span>
              )}
              <Button onClick={save} disabled={saving} size="lg" className="rounded-full sm:min-w-44">
                {saving ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Save className="size-4" aria-hidden />
                )}
                {saveLabel}
              </Button>
            </div>
          </ActionBar>
        )}
      </div>
    </div>
  );
}
