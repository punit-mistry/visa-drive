"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { FileText, KeyRound, Loader2, Plane } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ToneBadge } from "@/components/shared/status-badge";
import { Field, FieldGrid } from "@/components/shared/form-field";
import { DateField } from "@/components/shared/date-field";
import {
  DocumentsChecklist,
  isMissingMandatory,
} from "@/components/booking/documents-checklist";
import { RadioCards } from "@/components/booking/radio-cards";
import { PortalCredentialsForm } from "@/components/booking/portal-credentials-form";
import {
  fromDateInput,
  startOfToday,
  toDateInput,
} from "@/components/application/applicant-form";
import { TRAVEL_PURPOSES } from "@/lib/constants/countries";
import { friendlyError } from "@/lib/helpers/error-messages";
import { cn } from "@/lib/utils";

type StepKey = "login" | "trip" | "documents";

/**
 * What a customer still owes a submitted booking. The wizard asks only for
 * dates and travellers; the portal login, trip details and documents are
 * collected here, after submission, each with a done/pending state and an
 * action that opens the real form in place.
 */
export function NextStepsCard({
  applicationId,
  application,
  canUpload,
  canEditTrip,
}: {
  applicationId: Id<"applications">;
  application: Doc<"applications">;
  /** The status still accepts customer uploads. */
  canUpload: boolean;
  /** The booking has not reached processing, so trip details are editable. */
  canEditTrip: boolean;
}) {
  const credentials = useQuery(api.appointmentCredentials.getSummary, {
    target: { kind: "application", applicationId },
  });
  const checklist = useQuery(api.documents.listByApplication, { applicationId });
  const [open, setOpen] = useState<StepKey | null>(null);

  const loginDone = credentials?.exists === true;
  const tripDone =
    !!application.travelPurpose ||
    application.intendedArrivalDate !== undefined ||
    application.intendedDepartureDate !== undefined;
  const missingDocs = checklist
    ? checklist.checklist.filter(isMissingMandatory).length
    : null;
  const docsDone = missingDocs === 0;

  // Everything is in: the card has nothing left to say.
  if (credentials !== undefined && checklist !== undefined && loginDone && tripDone && docsDone) {
    return null;
  }

  // The first item still owed is the one the eye should land on.
  const firstTodo = !loginDone ? "login" : !docsDone ? "documents" : !tripDone ? "trip" : null;

  const toggle = (key: StepKey) => setOpen((current) => (current === key ? null : key));

  return (
    <Card id="next-steps">
      <CardHeader>
        <CardTitle>Next steps</CardTitle>
        <p className="text-sm text-muted-foreground">
          Booking submitted. These help us book your date.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <StepRow
          prominent={firstTodo === "login"}
          icon={KeyRound}
          title="Appointment portal login"
          description="We use it to book your date on the official site."
          loading={credentials === undefined}
          done={loginDone}
          actionLabel={loginDone ? "Update login" : "Add login"}
          expanded={open === "login"}
          onToggle={() => toggle("login")}
        >
          <PortalCredentialsForm target={{ kind: "application", applicationId }} />
        </StepRow>

        <StepRow
          prominent={firstTodo === "documents"}
          icon={FileText}
          title="Documents"
          description={
            missingDocs === null
              ? "Checking what is needed…"
              : missingDocs === 0
                ? "All required documents are uploaded."
                : `${missingDocs} required ${missingDocs === 1 ? "document" : "documents"} still to upload.`
          }
          loading={checklist === undefined}
          done={docsDone}
          actionLabel={docsDone ? "View documents" : "Upload documents"}
          expanded={open === "documents"}
          onToggle={() => toggle("documents")}
        >
          {checklist && (
            <DocumentsChecklist
              applicationId={applicationId}
              checklist={checklist}
              canUpload={canUpload}
            />
          )}
        </StepRow>

        <StepRow
          prominent={firstTodo === "trip"}
          icon={Plane}
          title="Trip details"
          description="Purpose and intended dates. Optional."
          optional
          done={tripDone}
          actionLabel={tripDone ? "Edit trip details" : "Add trip details"}
          disabled={!canEditTrip}
          expanded={open === "trip"}
          onToggle={() => toggle("trip")}
        >
          <TripDetailsForm
            applicationId={applicationId}
            application={application}
            onSaved={() => setOpen(null)}
          />
        </StepRow>
      </CardContent>
    </Card>
  );
}

function StepRow({
  icon: Icon,
  title,
  description,
  done,
  loading,
  optional,
  prominent,
  disabled,
  actionLabel,
  expanded,
  onToggle,
  children,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  description: string;
  done: boolean;
  loading?: boolean;
  optional?: boolean;
  prominent?: boolean;
  disabled?: boolean;
  actionLabel: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-4 transition-colors",
        prominent && !done ? "border-primary/50 shadow-sm ring-1 ring-primary/10" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span
            className={cn(
              "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
              done
                ? "bg-success-soft text-success"
                : prominent
                  ? "bg-brand-tint text-primary"
                  : "bg-surface text-muted-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className={cn("text-sm font-medium", prominent && "text-base")}>{title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {loading ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
          ) : (
            <ToneBadge
              size="sm"
              label={done ? "Done" : optional ? "Optional" : "To do"}
              tone={done ? "success" : optional ? "neutral" : "warning"}
            />
          )}
          <Button
            size="sm"
            variant={prominent && !done ? "default" : "outline"}
            onClick={onToggle}
            disabled={disabled || loading}
            aria-expanded={expanded}
          >
            {expanded ? "Close" : actionLabel}
          </Button>
        </div>
      </div>
      {expanded && <div className="mt-4 border-t border-border pt-4">{children}</div>}
    </div>
  );
}

function TripDetailsForm({
  applicationId,
  application,
  onSaved,
}: {
  applicationId: Id<"applications">;
  application: Doc<"applications">;
  onSaved: () => void;
}) {
  const update = useMutation(api.applications.updateMyTripDetails);
  const [purpose, setPurpose] = useState(application.travelPurpose ?? "");
  const [arrival, setArrival] = useState(toDateInput(application.intendedArrivalDate));
  const [departure, setDeparture] = useState(
    toDateInput(application.intendedDepartureDate),
  );
  const [saving, setSaving] = useState(false);
  const today = startOfToday();

  const dateError =
    arrival && departure && departure < arrival
      ? "Your return date cannot be before your arrival date."
      : undefined;

  async function save() {
    if (dateError) return;
    setSaving(true);
    try {
      await update({
        applicationId,
        patch: {
          travelPurpose: purpose,
          intendedArrivalDate: fromDateInput(arrival) ?? null,
          intendedDepartureDate: fromDateInput(departure) ?? null,
        },
      });
      toast.success("Trip details saved.");
      onSaved();
    } catch (error) {
      toast.error(friendlyError(error, "Could not save your trip details."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="text-[13px] font-medium">Purpose of travel</p>
        <RadioCards
          aria-label="Purpose of travel"
          value={purpose}
          onValueChange={setPurpose}
          columns={3}
          options={TRAVEL_PURPOSES.map((item) => ({
            value: item.value,
            title: item.label,
          }))}
        />
      </div>
      <FieldGrid>
        <Field label="Intended arrival" error={dateError}>
          <DateField
            value={arrival}
            onChange={setArrival}
            minDate={today}
            placeholder="Select arrival date"
          />
        </Field>
        <Field label="Intended return">
          <DateField
            value={departure}
            onChange={setDeparture}
            minDate={arrival ? new Date(`${arrival}T00:00:00`) : today}
            placeholder="Select return date"
          />
        </Field>
      </FieldGrid>
      <div className="flex justify-end">
        <Button onClick={save} disabled={saving || !!dateError}>
          {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Save trip details
        </Button>
      </div>
    </div>
  );
}
