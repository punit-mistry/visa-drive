"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import {
  CalendarCheck,
  CalendarClock,
  CalendarX,
  Loader2,
  NotebookPen,
  Pencil,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field } from "@/components/shared/form-field";
import { AppointmentStatusBadge } from "@/components/shared/status-badge";
import { useCurrentUser } from "@/hooks/use-current-user";
import { friendlyError } from "@/lib/helpers/error-messages";
import {
  checkDateWindow,
  earliestAppointmentDate,
  istMidnight,
  latestAppointmentDate,
  validateAppointmentPreferences,
} from "@/lib/helpers/appointment-dates";
import { formatDate, formatDateTime } from "@/lib/helpers/format";
import { PERMISSIONS } from "@/lib/constants/roles";
import type { AppointmentStatusValue } from "@/lib/constants/statuses";
import { cn } from "@/lib/utils";

type PanelApplication = Pick<
  Doc<"applications">,
  | "_id"
  | "referenceId"
  | "isDraft"
  | "paymentStatus"
  | "paymentMode"
  | "appointment"
  | "hasPreviousVisaRejection"
  | "previousVisaRejectionNote"
> & { pricing: { total: number } };

/* ------------------------------ date helpers ------------------------------ */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** `YYYY-MM-DD` for the IST calendar day an appointment date stores. */
function toInputValue(date: number): string {
  return new Date(date + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * `YYYY-MM-DD` to IST midnight. `Date.parse` reads the bare date as UTC
 * midnight, which `istMidnight` then maps onto that same calendar day in IST,
 * so the browser's own time zone never enters into it.
 */
function fromInputValue(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : istMidnight(parsed);
}

/** The clock, read once when the dialog mounts so renders stay pure. */
function useNow(): number {
  return useState(() => Date.now())[0];
}

function useDateBounds() {
  // Fixed for the life of the dialog.
  const now = useNow();
  return useMemo(
    () => ({
      min: toInputValue(earliestAppointmentDate(now)),
      max: toInputValue(latestAppointmentDate(now)),
    }),
    [now],
  );
}

/* -------------------------------- the card -------------------------------- */

export function AppointmentPanel({ application }: { application: PanelApplication }) {
  const { can } = useCurrentUser();
  const canManage = can(PERMISSIONS.APPOINTMENT_MANAGE);
  const sendPaymentRequest = useMutation(api.payments.sendPaymentRequest);
  const cancelAppointment = useMutation(api.appointments.cancelAppointment);

  const [dialog, setDialog] = useState<
    "confirm" | "reschedule" | "note" | "preferences" | null
  >(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const appointment = application.appointment;
  const status = (appointment?.status ?? "awaiting_confirmation") as AppointmentStatusValue;
  const confirmed = status === "confirmed" && appointment?.confirmedDate !== undefined;
  const preferred = [...(appointment?.preferredDates ?? [])].sort((a, b) => a - b);
  const unavailable = [...(appointment?.unavailableDates ?? [])].sort((a, b) => a - b);

  // Mirrors the server's own rule for when a payment can be asked for.
  const canRequestPayment =
    confirmed &&
    !application.isDraft &&
    ["unpaid", "pending", "partially_paid", "failed"].includes(application.paymentStatus) &&
    (application.paymentMode === "pay_now" ||
      application.paymentMode === "pay_after_confirmation") &&
    application.pricing.total > 0;

  async function sendRequest() {
    setSending(true);
    try {
      const result = await sendPaymentRequest({ applicationId: application._id });
      if (result.sent) toast.success("Payment request sent to the customer.");
      else toast.info("The payment request was already sent recently.");
    } catch (error) {
      toast.error(friendlyError(error, "Could not send the payment request."));
    } finally {
      setSending(false);
    }
  }

  async function cancel(reason?: string) {
    if (!reason) return;
    try {
      await cancelAppointment({ applicationId: application._id, reason });
      toast.success("Appointment cancelled. The customer has been told.");
    } catch (error) {
      toast.error(friendlyError(error, "Could not cancel the appointment."));
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="size-4" aria-hidden />
          Appointment
        </CardTitle>
        <AppointmentStatusBadge status={status} />
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          Preferred dates are not confirmed appointments. Nothing is booked, and the
          customer is not asked to pay, until a date is confirmed here.
        </p>

        {confirmed && appointment?.confirmedDate !== undefined && (
          <div className="rounded-lg border border-border p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Confirmed date
            </p>
            <p className="mt-1 text-lg font-semibold">
              {formatDate(appointment.confirmedDate, "long")}
            </p>
            {appointment.confirmedAt && (
              <p className="text-xs text-muted-foreground">
                Confirmed {formatDateTime(appointment.confirmedAt)} · version{" "}
                {appointment.version}
              </p>
            )}
          </div>
        )}

        {status === "cancelled" && appointment?.cancelledReason && (
          <div className="rounded-lg border border-border p-4 text-sm">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Cancelled · version {appointment.version}
            </p>
            <p className="mt-1">{appointment.cancelledReason}</p>
          </div>
        )}

        <DateChips
          label="Customer's preferred dates"
          empty="No preferred dates on file."
          dates={preferred}
          highlight={appointment?.confirmedDate}
          tone="preferred"
        />
        <DateChips
          label="Dates the customer cannot do"
          empty="None marked."
          dates={unavailable}
          tone="unavailable"
        />

        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Previous visa rejection
            </p>
            <p className="mt-1">
              {application.hasPreviousVisaRejection === undefined
                ? "Not answered"
                : application.hasPreviousVisaRejection
                  ? "Yes"
                  : "No"}
            </p>
            {application.hasPreviousVisaRejection &&
              application.previousVisaRejectionNote && (
                <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                  {application.previousVisaRejectionNote}
                </p>
              )}
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Internal note (staff only)
            </p>
            <p className="mt-1 whitespace-pre-wrap">
              {appointment?.staffNote || (
                <span className="text-muted-foreground">No note.</span>
              )}
            </p>
          </div>
        </div>

        {appointment && (
          <p className="text-xs text-muted-foreground">
            Record version {appointment.version} · updated{" "}
            {formatDateTime(appointment.updatedAt)}
          </p>
        )}

        {canManage ? (
          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            {!application.isDraft && status !== "confirmed" && (
              <Button size="sm" onClick={() => setDialog("confirm")}>
                <CalendarCheck className="size-4" aria-hidden />
                Confirm appointment
              </Button>
            )}
            {confirmed && (
              <Button size="sm" variant="outline" onClick={() => setDialog("reschedule")}>
                <CalendarClock className="size-4" aria-hidden />
                Reschedule
              </Button>
            )}
            {appointment && status !== "cancelled" && (
              <Button
                size="sm"
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => setCancelOpen(true)}
              >
                <CalendarX className="size-4" aria-hidden />
                Cancel appointment
              </Button>
            )}
            {canRequestPayment && (
              <Button size="sm" variant="outline" onClick={sendRequest} disabled={sending}>
                {sending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Send className="size-4" aria-hidden />
                )}
                Send payment request
              </Button>
            )}
            {appointment && (
              <Button size="sm" variant="ghost" onClick={() => setDialog("note")}>
                <NotebookPen className="size-4" aria-hidden />
                Edit internal note
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setDialog("preferences")}>
              <Pencil className="size-4" aria-hidden />
              Edit preferences
            </Button>
          </div>
        ) : (
          <p className="border-t border-border pt-4 text-xs text-muted-foreground">
            Your role can view appointments but not change them.
          </p>
        )}
      </CardContent>

      {dialog === "confirm" && (
        <DatePickDialog
          mode="confirm"
          application={application}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "reschedule" && (
        <DatePickDialog
          mode="reschedule"
          application={application}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "note" && (
        <NoteDialog application={application} onClose={() => setDialog(null)} />
      )}
      {dialog === "preferences" && (
        <PreferencesDialog application={application} onClose={() => setDialog(null)} />
      )}

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        destructive
        requireReason
        title="Cancel this appointment?"
        description={
          <>
            The customer is told the appointment is cancelled and sees your reason. The
            application itself stays open and nothing is refunded. They can propose new
            dates unless they have already paid.
          </>
        }
        confirmLabel="Cancel appointment"
        cancelLabel="Keep appointment"
        reasonLabel="Reason for cancelling"
        onConfirm={cancel}
      />
    </Card>
  );
}

/* ------------------------------ date chip rows ----------------------------- */

function DateChips({
  label,
  empty,
  dates,
  highlight,
  tone,
}: {
  label: string;
  empty: string;
  dates: number[];
  highlight?: number;
  tone: "preferred" | "unavailable";
}) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      {dates.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {dates.map((date) => {
            const isChosen = highlight === date;
            return (
              <li
                key={date}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums",
                  isChosen
                    ? "border-primary bg-primary/10 text-primary"
                    : tone === "unavailable"
                      ? "border-border bg-muted text-muted-foreground line-through"
                      : "border-border bg-card",
                )}
              >
                {formatDate(date)}
                {isChosen && <span className="sr-only"> (confirmed)</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ----------------------- confirm / reschedule dialog ---------------------- */

function DatePickDialog({
  mode,
  application,
  onClose,
}: {
  mode: "confirm" | "reschedule";
  application: PanelApplication;
  onClose: () => void;
}) {
  const confirmAppointment = useMutation(api.appointments.confirmAppointment);
  const rescheduleAppointment = useMutation(api.appointments.rescheduleAppointment);
  const bounds = useDateBounds();

  const appointment = application.appointment;
  const unavailable = useMemo(
    () => new Set(appointment?.unavailableDates ?? []),
    [appointment?.unavailableDates],
  );
  const now = useNow();
  const earliest = useMemo(() => earliestAppointmentDate(now), [now]);
  const quickPicks = useMemo(
    () =>
      [...(appointment?.preferredDates ?? [])]
        .filter((d) => d >= earliest && !unavailable.has(d))
        .sort((a, b) => a - b),
    [appointment?.preferredDates, earliest, unavailable],
  );

  const [value, setValue] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isReschedule = mode === "reschedule";

  function validate(): number | null {
    const date = fromInputValue(value);
    if (date === null) {
      setError("Choose a date.");
      return null;
    }
    const problem = checkDateWindow(date, Date.now());
    if (problem) {
      setError(problem.message);
      return null;
    }
    if (unavailable.has(date)) {
      setError(
        `The customer marked ${formatDate(date, "long")} as unavailable. Pick another date, or edit their unavailable dates first.`,
      );
      return null;
    }
    if (isReschedule && date === appointment?.confirmedDate) {
      setError("That is already the appointment date.");
      return null;
    }
    if (isReschedule && text.trim().length < 3) {
      setError("Give the customer a reason for the change.");
      return null;
    }
    return date;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    const date = validate();
    if (date === null) return;

    setSaving(true);
    try {
      if (isReschedule) {
        await rescheduleAppointment({
          applicationId: application._id,
          date,
          reason: text.trim(),
        });
        toast.success("Appointment rescheduled. The customer has been told.");
      } else {
        const result = await confirmAppointment({
          applicationId: application._id,
          date,
          note: text.trim() || undefined,
        });
        toast.success(
          result.paymentRequested
            ? "Appointment confirmed. The customer has been asked to pay."
            : "Appointment confirmed.",
        );
      }
      onClose();
    } catch (caught) {
      const message = friendlyError(caught, "Could not save the appointment.");
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>
              {isReschedule ? "Reschedule appointment" : "Confirm appointment"}
            </DialogTitle>
            <DialogDescription>
              {isReschedule
                ? "The customer is told the new date and your reason. Payment is not affected."
                : "The customer is told this date and asked to pay. Pick a date the embassy actually has."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {quickPicks.length > 0 && (
              <div className="space-y-2">
                <p className="text-[13px] font-medium">Customer&apos;s preferred dates</p>
                <div className="flex flex-wrap gap-2">
                  {quickPicks.map((date) => {
                    const input = toInputValue(date);
                    return (
                      <Button
                        key={date}
                        type="button"
                        size="sm"
                        variant={value === input ? "default" : "outline"}
                        aria-pressed={value === input}
                        onClick={() => {
                          setValue(input);
                          setError(null);
                        }}
                      >
                        {formatDate(date)}
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

            <Field
              label={quickPicks.length > 0 ? "Or another date" : "Appointment date"}
              required
              htmlFor="appointment-date"
              hint="Any date from tomorrow, up to two years ahead, that the customer has not ruled out."
            >
              <Input
                id="appointment-date"
                type="date"
                min={bounds.min}
                max={bounds.max}
                value={value}
                onChange={(event) => {
                  setValue(event.target.value);
                  setError(null);
                }}
              />
            </Field>

            {unavailable.size > 0 && (
              <p className="text-xs text-muted-foreground">
                Not available for this customer:{" "}
                {[...unavailable]
                  .sort((a, b) => a - b)
                  .map((d) => formatDate(d))
                  .join(", ")}
                .
              </p>
            )}

            <Field
              label={isReschedule ? "Reason (shown to the customer)" : "Internal note"}
              required={isReschedule}
              htmlFor="appointment-text"
              hint={
                isReschedule
                  ? undefined
                  : "Optional. Staff only, never shown to the customer."
              }
            >
              <Textarea
                id="appointment-text"
                rows={3}
                maxLength={2000}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </Field>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {isReschedule ? "Reschedule" : "Confirm date"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ internal note ----------------------------- */

function NoteDialog({
  application,
  onClose,
}: {
  application: PanelApplication;
  onClose: () => void;
}) {
  const setNote = useMutation(api.appointments.setAppointmentStaffNote);
  const initial = application.appointment?.staffNote ?? "";
  const [note, setNoteValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await setNote({ applicationId: application._id, note });
      toast.success("Internal note saved.");
      onClose();
    } catch (caught) {
      setError(friendlyError(caught, "Could not save the note."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Internal appointment note</DialogTitle>
            <DialogDescription>
              Staff only. It is never shown to the customer or the partner.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-4">
            <Label htmlFor="appointment-staff-note">Note</Label>
            <Textarea
              id="appointment-staff-note"
              rows={5}
              maxLength={2000}
              value={note}
              onChange={(event) => setNoteValue(event.target.value)}
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || note.trim() === initial.trim()}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Save note
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ----------------------------- staff preferences --------------------------- */

function PreferencesDialog({
  application,
  onClose,
}: {
  application: PanelApplication;
  onClose: () => void;
}) {
  const update = useMutation(api.appointments.updateAppointmentPreferencesAsStaff);
  const bounds = useDateBounds();
  const appointment = application.appointment;
  const now = useNow();
  const earliest = useMemo(() => earliestAppointmentDate(now), [now]);

  // The server re-checks every stored date against today's window, so a date
  // that has since passed would make every save fail. Start without them.
  const [initial] = useState(() => {
    const all = [
      ...(appointment?.preferredDates ?? []),
      ...(appointment?.unavailableDates ?? []),
    ];
    return {
      preferred: (appointment?.preferredDates ?? []).filter((d) => d >= earliest),
      unavailable: (appointment?.unavailableDates ?? []).filter((d) => d >= earliest),
      droppedPast: all.filter((d) => d < earliest).length,
    };
  });

  const [preferred, setPreferred] = useState<number[]>(initial.preferred);
  const [unavailable, setUnavailable] = useState<number[]>(initial.unavailable);
  const [preferredInput, setPreferredInput] = useState("");
  const [unavailableInput, setUnavailableInput] = useState("");
  const [rejection, setRejection] = useState<boolean | undefined>(
    application.hasPreviousVisaRejection,
  );
  const [rejectionNote, setRejectionNote] = useState(
    application.previousVisaRejectionNote ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function add(kind: "preferred" | "unavailable") {
    const raw = kind === "preferred" ? preferredInput : unavailableInput;
    const date = fromInputValue(raw);
    if (date === null) {
      setError("Choose a date to add.");
      return;
    }
    const problem = checkDateWindow(date, Date.now());
    if (problem) {
      setError(problem.message);
      return;
    }
    const other = kind === "preferred" ? unavailable : preferred;
    if (other.includes(date)) {
      setError("A date cannot be both preferred and unavailable.");
      return;
    }
    setError(null);
    const setList = kind === "preferred" ? setPreferred : setUnavailable;
    setList((list) => (list.includes(date) ? list : [...list, date].sort((a, b) => a - b)));
    if (kind === "preferred") setPreferredInput("");
    else setUnavailableInput("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);

    const confirmedDate =
      appointment?.status === "confirmed" ? appointment.confirmedDate : undefined;
    const check = validateAppointmentPreferences({
      preferredDates: preferred,
      unavailableDates: unavailable,
      confirmedDate,
    });
    if (!check.ok) {
      setError(check.problem.message);
      return;
    }
    if (rejection === true && rejectionNote.trim().length < 5) {
      setError("Add a short note about the previous visa rejection.");
      return;
    }

    setSaving(true);
    try {
      await update({
        applicationId: application._id,
        preferredDates: check.preferredDates,
        unavailableDates: check.unavailableDates,
        ...(rejection !== application.hasPreviousVisaRejection ||
        (rejection === true &&
          rejectionNote.trim() !== (application.previousVisaRejectionNote ?? ""))
          ? {
              hasPreviousVisaRejection: rejection,
              previousVisaRejectionNote:
                rejection === true ? rejectionNote.trim() : undefined,
            }
          : {}),
      });
      toast.success("Appointment preferences updated.");
      onClose();
    } catch (caught) {
      const message = friendlyError(caught, "Could not save the preferences.");
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Edit appointment preferences</DialogTitle>
            <DialogDescription>
              Staff override of the customer&apos;s dates. The change is written to the
              audit log. It does not confirm anything.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {initial.droppedPast > 0 && (
              <p className="rounded-lg border border-warning/25 bg-warning-soft p-3 text-xs text-warning">
                {initial.droppedPast} saved date{initial.droppedPast === 1 ? " has" : "s have"}{" "}
                already passed and {initial.droppedPast === 1 ? "was" : "were"} left out.
                Saving removes {initial.droppedPast === 1 ? "it" : "them"}.
              </p>
            )}

            <DateListEditor
              label="Preferred dates"
              hint="At least one. Up to 15."
              dates={preferred}
              inputValue={preferredInput}
              onInput={setPreferredInput}
              onAdd={() => add("preferred")}
              onRemove={(d) => setPreferred((l) => l.filter((x) => x !== d))}
              min={bounds.min}
              max={bounds.max}
              id="pref-preferred"
            />
            <DateListEditor
              label="Unavailable dates"
              hint="Dates the customer cannot do. Up to 60."
              dates={unavailable}
              inputValue={unavailableInput}
              onInput={setUnavailableInput}
              onAdd={() => add("unavailable")}
              onRemove={(d) => setUnavailable((l) => l.filter((x) => x !== d))}
              min={bounds.min}
              max={bounds.max}
              id="pref-unavailable"
            />

            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Checkbox
                  id="pref-rejection"
                  checked={rejection === true}
                  onCheckedChange={(value) => setRejection(value === true)}
                />
                <Label htmlFor="pref-rejection">Previous visa rejection</Label>
              </div>
              {rejection === true && (
                <Textarea
                  aria-label="Previous visa rejection note"
                  rows={3}
                  maxLength={1000}
                  value={rejectionNote}
                  onChange={(event) => setRejectionNote(event.target.value)}
                  placeholder="Which country, roughly when, and why it was refused."
                />
              )}
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Save preferences
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DateListEditor({
  id,
  label,
  hint,
  dates,
  inputValue,
  onInput,
  onAdd,
  onRemove,
  min,
  max,
}: {
  id: string;
  label: string;
  hint: string;
  dates: number[];
  inputValue: string;
  onInput: (value: string) => void;
  onAdd: () => void;
  onRemove: (date: number) => void;
  min: string;
  max: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="date"
          min={min}
          max={max}
          value={inputValue}
          onChange={(event) => onInput(event.target.value)}
        />
        <Button type="button" variant="outline" onClick={onAdd} disabled={!inputValue}>
          Add
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {dates.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {dates.map((date) => (
            <li
              key={date}
              className="flex items-center gap-1 rounded-full border border-border bg-card py-0.5 pl-2.5 pr-1 text-xs tabular-nums"
            >
              {formatDate(date)}
              <button
                type="button"
                onClick={() => onRemove(date)}
                className="rounded-full p-1 text-muted-foreground hover:text-foreground focus-brand"
                aria-label={`Remove ${formatDate(date)}`}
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
