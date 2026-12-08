"use client";

import { useMemo, useState } from "react";
import React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCircle2,
  CreditCard,
  FileText,
  History,
  KeyRound,
  Loader2,
  Plane,
  Plus,
  Printer,
  Save,
  Send,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { WizardStepper } from "@/components/customer/wizard-stepper";
import { BookingSummary } from "@/components/customer/booking-summary";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-header";
import { Field, FieldGrid, FormSection } from "@/components/shared/form-field";
import { CountrySelect } from "@/components/shared/country-select";
import { DateField } from "@/components/shared/date-field";
import { PhoneField } from "@/components/shared/phone-field";
import { FileDropzone } from "@/components/shared/file-dropzone";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DetailSkeleton, ErrorState } from "@/components/shared/states";
import { Confetti } from "@/components/shared/confetti";
import { DocumentStatusBadge } from "@/components/shared/status-badge";
import { useDocumentUpload } from "@/hooks/use-document-upload";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { formatBytes } from "@/lib/constants/documents";
import { TRAVEL_PURPOSES } from "@/lib/constants/countries";
import { computePricing, formatMoney } from "@/lib/helpers/pricing";
import type { PriceBreakdown } from "@/lib/helpers/pricing";
import { formatDate } from "@/lib/helpers/format";
import { cn } from "@/lib/utils";
import {
  fieldLabel,
  friendlyError,
  isPreferredDateProblem,
  parseIncompleteApplication,
  pruneIncomplete,
  type IncompleteApplication,
} from "@/lib/helpers/error-messages";
import {
  ApplicantForm,
  fromDateInput,
  missingFor,
  startOfToday,
  toDateInput,
} from "@/components/application/applicant-form";
import { IncompleteChecklist } from "@/components/shared/incomplete-checklist";
import { FieldError } from "@/components/shared/form-field";
import { PortalCredentialsForm } from "@/components/booking/portal-credentials-form";
import { AppointmentPreferencesForm } from "@/components/booking/appointment-preferences-form";
import { ApplicationStatusBadge } from "@/components/shared/status-badge";

/**
 * The booking wizard.
 *
 * Six steps, one decision each, with the price and the chosen service pinned
 * to the side of the page the whole way through. Appointment-portal login and
 * preferred dates come first because they are what the booking is for.
 * Everything the customer types on the trip step stays in local state until a
 * step boundary, where one mutation writes it — so a half-typed passport
 * number never reaches the database, and a refresh never silently drops a
 * filled-in step.
 */

/**
 * The largest party the wizard will take, matching the clamp in
 * `applications.createDraft` and `applications.saveDraftStep`. Anything above
 * this is a group booking, which goes through the team rather than the form.
 */
const MAX_TRAVELLERS = 20;

/** Named so a re-order cannot leave a stale numeric literal behind. */
const STEP = {
  CREDENTIALS: 1,
  PREFERENCES: 2,
  TRIP: 3,
  TRAVELLERS: 4,
  DOCUMENTS: 5,
  REVIEW: 6,
} as const;

const STEPS = [
  {
    id: STEP.CREDENTIALS,
    label: "Appointment portal",
    description: "Your login for the appointment site",
  },
  {
    id: STEP.PREFERENCES,
    label: "Appointment dates",
    description: "Preferred and unavailable days",
  },
  { id: STEP.TRIP, label: "Trip details", description: "Where and when you travel" },
  {
    id: STEP.TRAVELLERS,
    label: "Travellers",
    description: "Passport and contact details",
  },
  {
    id: STEP.DOCUMENTS,
    label: "Documents",
    description: "Uploads against the checklist",
  },
  { id: STEP.REVIEW, label: "Review & submit", description: "Confirm before sending" },
];

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

type DraftData = FunctionReturnType<typeof api.applications.getDraft>;

export default function DraftWizardPage() {
  const applicationId = param(useParams().applicationId) as Id<"applications">;
  const router = useRouter();
  const draft = useQuery(api.applications.getDraft, { applicationId });
  // Held here, not in the wizard: once the submit lands the draft query flips
  // to "not a draft" and the wizard unmounts, but the confirmation must stay.
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  if (draft === undefined) return <DetailSkeleton />;
  if (draft === null) {
    return (
      <ErrorState
        title="Draft not found"
        description="This booking does not exist or you do not have access to it."
      />
    );
  }

  if (submittedRef) {
    const a = draft.application;
    return (
      <SubmittedScreen
        applicationId={applicationId}
        referenceId={submittedRef}
        status={a.status}
        customerName={a.customerName}
        customerEmail={a.customerEmail}
        customerPhone={a.customerPhone}
        visaProductName={a.visaProductName}
        destinationName={a.destinationName}
        travellerCount={a.travellerCount}
        preferredDates={a.appointment?.preferredDates ?? []}
      />
    );
  }

  if (!draft.application.isDraft) {
    // Not an error — the customer finished this one. Landing back on the
    // wizard usually means a stale tab or the back button, so the page points
    // at the live application rather than scolding them.
    return (
      <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
        <span className="animate-success-pop flex size-14 items-center justify-center rounded-full bg-success-soft text-success">
          <BadgeCheck className="size-7" aria-hidden strokeWidth={2.2} />
        </span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">
          This booking has already been submitted
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Nothing more to fill in. You can follow its status and manage its documents
          from your bookings page.
        </p>
        <p className="mt-4 font-mono text-sm font-semibold tracking-tight">
          {draft.application.referenceId}
        </p>
        <div className="mt-7 flex w-full flex-col gap-2 sm:flex-row-reverse">
          <Button
            size="lg"
            className="sm:flex-1"
            onClick={() => router.push(`/dashboard/applications/${applicationId}`)}
          >
            View my booking
            <ArrowRight className="size-4" aria-hidden />
          </Button>
          <Button asChild variant="outline" size="lg" className="sm:flex-1">
            <Link href="/dashboard/applications">All bookings</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DraftWizard
      key={draft.application._id}
      applicationId={applicationId}
      draft={draft}
      onSubmitted={setSubmittedRef}
    />
  );
}

function DraftWizard({
  applicationId,
  draft,
  onSubmitted,
}: {
  applicationId: Id<"applications">;
  draft: DraftData;
  onSubmitted: (referenceId: string) => void;
}) {
  const router = useRouter();
  const checklist = useQuery(api.documents.listByApplication, { applicationId });
  // B2C: the application target resolves to the customer's own saved record,
  // so this also reflects credentials saved for an earlier booking.
  const credentials = useQuery(api.appointmentCredentials.getSummary, {
    target: { kind: "application", applicationId },
  });
  const prefsDirtyRef = React.useRef(false);
  const saveStep = useMutation(api.applications.saveDraftStep);
  const submit = useMutation(api.applications.submit);
  const app = draft.application;
  const product = draft.product;

  const [step, setStep] = useState(() =>
    Math.max(STEP.CREDENTIALS, Math.min(app.currentStep ?? 1, STEP.REVIEW)),
  );
  // Stepping back must not lock the way forward through steps already seen.
  const [maxReached, setMaxReached] = useState(step);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [incomplete, setIncomplete] = useState<IncompleteApplication | null>(null);
  const [termsTried, setTermsTried] = useState(false);

  const initialTrip = useMemo(
    () => ({
      travellerCount: app.travellerCount,
      departureCountry: app.departureCountry ?? "",
      travelPurpose: app.travelPurpose ?? "",
      intendedArrivalDate: toDateInput(app.intendedArrivalDate),
      intendedDepartureDate: toDateInput(app.intendedDepartureDate),
      previousTravelHistory: app.previousTravelHistory ?? "",
      customerPhone: app.customerPhone ?? "",
    }),
    [
      app.travellerCount,
      app.departureCountry,
      app.travelPurpose,
      app.intendedArrivalDate,
      app.intendedDepartureDate,
      app.previousTravelHistory,
      app.customerPhone,
    ],
  );

  const [trip, setTrip] = useState(initialTrip);
  const [termsAccepted, setTermsAccepted] = useState(app.termsAcceptedAt !== undefined);

  // The refused-submit checklist, minus whatever has been fixed since.
  const liveIncomplete = useMemo(() => {
    if (!incomplete) return null;
    const required = new Set(product?.requiredApplicantFields ?? []);
    return pruneIncomplete(incomplete, {
      travellers: draft.applicants.map((a) => ({
        id: a._id,
        missingKeys: missingFor(a, required),
      })),
      uploaded: draft.documents.map((d) => ({
        documentKey: d.documentKey,
        applicantId: d.applicantId,
      })),
      termsAccepted,
      travellerCount: app.travellerCount,
      hasPreferredDates: (app.appointment?.preferredDates.length ?? 0) > 0,
    });
  }, [
    incomplete,
    draft,
    product,
    termsAccepted,
    app.travellerCount,
    app.appointment?.preferredDates.length,
  ]);
  const [dateError, setDateError] = useState<string | null>(null);

  // The trip step buffers edits locally, so it can hold unsaved work when the
  // tab closes. (The dates form guards itself.)
  const tripDirty = useMemo(
    () => JSON.stringify(trip) !== JSON.stringify(initialTrip),
    [trip, initialTrip],
  );
  useUnsavedChanges(tripDirty);

  const requiredFields = useMemo(
    () => new Set(product?.requiredApplicantFields ?? []),
    [product?.requiredApplicantFields],
  );

  // Priced with the same helper the server uses, so what the rail shows and
  // what `saveDraftStep` writes can never drift. The server still recomputes.
  const livePricing: PriceBreakdown = useMemo(() => {
    if (!product) return app.pricing;
    return computePricing({
      currency: product.currency,
      governmentFee: product.governmentFee,
      serviceFee: product.serviceFee,
      additionalCharges: product.additionalCharges,
      taxPercent: product.taxPercent,
      travellerCount: trip.travellerCount,
      promoPrice: product.promoPrice,
      promoEndsAt: product.promoEndsAt,
    });
  }, [product, trip.travellerCount, app.pricing]);

  function tripPatch() {
    return {
      travellerCount: trip.travellerCount,
      departureCountry: trip.departureCountry.trim() || undefined,
      travelPurpose: trip.travelPurpose.trim() || undefined,
      intendedArrivalDate: fromDateInput(trip.intendedArrivalDate),
      intendedDepartureDate: fromDateInput(trip.intendedDepartureDate),
      previousTravelHistory: trip.previousTravelHistory.trim() || undefined,
      customerPhone: trip.customerPhone.trim() || undefined,
    };
  }

  function validateDates(): boolean {
    if (trip.intendedArrivalDate && trip.intendedDepartureDate) {
      const arrival = Date.parse(`${trip.intendedArrivalDate}T00:00:00`);
      const departure = Date.parse(`${trip.intendedDepartureDate}T00:00:00`);
      if (Number.isFinite(arrival) && Number.isFinite(departure) && departure < arrival) {
        setDateError("Your return date cannot be before your arrival date.");
        requestAnimationFrame(() => document.getElementById("trip-arrival")?.focus());
        return false;
      }
    }
    setDateError(null);
    return true;
  }

  async function saveTripDetails(nextStep: number) {
    if (!validateDates()) {
      toast.error("Please check your travel dates.");
      return;
    }
    setSaving(true);
    try {
      await saveStep({ applicationId, step: nextStep, patch: tripPatch() });
      setStep(nextStep);
      setMaxReached((furthest) => Math.max(furthest, nextStep));
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      toast.error(
        friendlyError(error, "Could not save your progress."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveAndExit() {
    setSaving(true);
    try {
      await saveStep({ applicationId, step, patch: tripPatch() });
      toast.success("Draft saved. Pick it up any time from your bookings.");
      router.push("/dashboard/applications");
    } catch (error) {
      toast.error(
        friendlyError(error, "Could not save your progress."),
      );
    } finally {
      setSaving(false);
    }
  }

  /**
   * Change the party size from somewhere other than step 1.
   *
   * The travellers step needs this: someone who said "2" and then finds a
   * fourth person is coming should not have to walk back a step to say so.
   * It writes through `saveDraftStep`, which recomputes the price from the
   * catalogue row — the count is a price input, so it can never be changed
   * locally and left for the server to believe later.
   */
  async function setTravellerCount(next: number) {
    const clamped = Math.max(1, Math.min(Math.floor(next), MAX_TRAVELLERS));
    if (clamped === trip.travellerCount) return;

    const previous = trip.travellerCount;
    // Optimistic, so the price rail and the count move with the button rather
    // than a round trip later; rolled back if the write fails.
    setTrip((current) => ({ ...current, travellerCount: clamped }));
    try {
      await saveStep({ applicationId, patch: { travellerCount: clamped } });
    } catch (error) {
      setTrip((current) => ({ ...current, travellerCount: previous }));
      toast.error(
        friendlyError(error, "Could not update the number of travellers."),
      );
      throw error;
    }
  }

  async function goToStep(nextStep: number, opts?: { discardDates?: boolean }) {
    // Unsaved dates live in the dates form; leaving would drop them.
    if (
      step === STEP.PREFERENCES &&
      nextStep !== step &&
      prefsDirtyRef.current &&
      !opts?.discardDates &&
      !window.confirm("You have unsaved changes to your dates. Leave without saving?")
    ) {
      return;
    }
    // Moving away from the trip step must not lose what is in the buffer.
    if (step === STEP.TRIP && tripDirty) {
      await saveTripDetails(nextStep);
      return;
    }
    setSaving(true);
    try {
      await saveStep({ applicationId, step: nextStep, patch: {} });
      setStep(nextStep);
      setMaxReached((furthest) => Math.max(furthest, nextStep));
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      toast.error(
        friendlyError(error, "Could not save your progress."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit() {
    if (!termsAccepted) {
      setTermsTried(true);
      document.getElementById("terms")?.focus();
      return;
    }
    setSubmitting(true);
    setIncomplete(null);
    try {
      const result = await submit({ applicationId, acceptTerms: true });
      onSubmitted(result.referenceId);
      return;
    } catch (error) {
      const details = parseIncompleteApplication(error);
      if (details) {
        setIncomplete(details);
        const needsDates = details.problems.some(isPreferredDateProblem);
        const otherProblems = details.problems.some((p) => !isPreferredDateProblem(p));
        if (needsDates && details.travellers.length === 0 && !otherProblems) {
          setStep(STEP.PREFERENCES);
        } else if (details.travellers.length > 0 || otherProblems) {
          setStep(STEP.TRAVELLERS);
        } else if (details.documents.length > 0) {
          setStep(STEP.DOCUMENTS);
        } else {
          setStep(needsDates ? STEP.PREFERENCES : STEP.TRIP);
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
        toast.error("A few things still need your attention.");
      } else {
        toast.error(
          friendlyError(error, "Could not submit the booking."),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  const busy = saving || submitting;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Complete your booking"
        description={`${app.referenceId} · ${app.visaProductName} · ${app.destinationName}`}
        breadcrumbs={[
          { label: "Bookings", href: "/dashboard/applications" },
          { label: "Draft" },
        ]}
        actions={
          <>
            <SaveStatus dirty={tripDirty} saving={saving} savedAt={app.lastAutosaveAt} />
            <Button variant="outline" onClick={saveAndExit} disabled={busy}>
              <Save className="size-4" aria-hidden />
              Save and exit
            </Button>
          </>
        }
      />

      <div className="rounded-2xl border border-border bg-card p-5">
        <WizardStepper
          steps={STEPS}
          current={step}
          maxReached={maxReached}
          disabled={busy}
          onSelect={(id) => {
            if (id !== step) void goToStep(id);
          }}
        />
      </div>

      {liveIncomplete && (
        <IncompleteChecklist
          info={liveIncomplete}
          onFix={(target) => {
            void goToStep(target === "travellers" ? STEP.TRAVELLERS : STEP.DOCUMENTS);
          }}
          onFixDates={() => {
            void goToStep(STEP.PREFERENCES);
          }}
        />
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {step === STEP.CREDENTIALS && (
            <CredentialsStep
              applicationId={applicationId}
              hasCredentials={credentials?.exists === true}
              busy={busy}
              onContinue={() => goToStep(STEP.PREFERENCES)}
            />
          )}

          {step === STEP.PREFERENCES && (
            <PreferencesStep
              applicationId={applicationId}
              app={app}
              busy={busy}
              onBack={() => goToStep(STEP.CREDENTIALS)}
              onDirtyChange={(dirty) => {
                prefsDirtyRef.current = dirty;
              }}
              onSaved={() => {
                prefsDirtyRef.current = false;
                void goToStep(STEP.TRIP, { discardDates: true });
              }}
            />
          )}

          {step === STEP.TRIP && (
            <TripStep
              trip={trip}
              setTrip={setTrip}
              dateError={
                dateError &&
                trip.intendedArrivalDate &&
                trip.intendedDepartureDate &&
                trip.intendedDepartureDate < trip.intendedArrivalDate
                  ? dateError
                  : null
              }
              saving={saving}
              onBack={() => goToStep(STEP.PREFERENCES)}
              onContinue={() => saveTripDetails(STEP.TRAVELLERS)}
            />
          )}

          {step === STEP.TRAVELLERS && (
            <TravellersStep
              applicationId={applicationId}
              applicants={draft.applicants}
              travellerCount={trip.travellerCount}
              requiredFields={requiredFields}
              busy={busy}
              onBack={() => goToStep(STEP.TRIP)}
              onContinue={() => goToStep(STEP.DOCUMENTS)}
              onTravellerCountChange={setTravellerCount}
            />
          )}

          {step === STEP.DOCUMENTS && (
            <DocumentsStep
              applicationId={applicationId}
              checklist={checklist}
              canUpload={checklist?.canUpload ?? true}
              busy={busy}
              onBack={() => goToStep(STEP.TRAVELLERS)}
              onContinue={() => goToStep(STEP.REVIEW)}
            />
          )}

          {step === STEP.REVIEW && (
            <ReviewStep
              app={app}
              credentials={credentials}
              trip={trip}
              applicants={draft.applicants}
              requiredFields={requiredFields}
              checklist={checklist}
              pricing={livePricing}
              termsAccepted={termsAccepted}
              setTermsAccepted={setTermsAccepted}
              termsError={termsTried && !termsAccepted}
              submitting={submitting}
              busy={busy}
              onEdit={(target) => goToStep(target)}
              onSubmit={handleSubmit}
            />
          )}
        </div>

        <div className="xl:relative">
          <BookingSummary
            className="xl:sticky xl:top-6"
            visaProductName={app.visaProductName}
            destinationName={app.destinationName}
            destinationCountryCode={draft.destination?.countryCode}
            visaType={product?.visaType}
            travellerCount={trip.travellerCount}
            pricing={livePricing}
            processingTimeMinDays={product?.processingTimeMinDays}
            processingTimeMaxDays={product?.processingTimeMaxDays}
            processingTimeNote={product?.processingTimeNote}
            isDemoContent={product?.isDemoContent}
            footnote="Fees are re-checked against the catalogue on our server when you submit. You pay only after your appointment date is confirmed."
          />
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 chrome bits                                */
/* -------------------------------------------------------------------------- */

function SaveStatus({
  dirty,
  saving,
  savedAt,
}: {
  dirty: boolean;
  saving: boolean;
  savedAt?: number;
}) {
  if (saving) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Saving…
      </span>
    );
  }
  if (dirty) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="size-1.5 rounded-full bg-warning" aria-hidden />
        Unsaved changes
      </span>
    );
  }
  if (!savedAt) return null;
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <CheckCircle2 className="size-3.5 text-success" aria-hidden />
      Saved
    </span>
  );
}

/** Footer shared by every step so Back/Continue never move between steps. */
function StepFooter({
  onBack,
  onContinue,
  continueLabel = "Save and continue",
  busy,
  continueIcon,
  continueDisabled = false,
}: {
  onBack?: () => void;
  onContinue: () => void;
  continueLabel?: string;
  busy: boolean;
  continueIcon?: React.ReactNode;
  /** Blocks Continue without showing the busy spinner. */
  continueDisabled?: boolean;
}) {
  return (
    <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
      {onBack ? (
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          <ArrowLeft className="size-4" aria-hidden />
          Back
        </Button>
      ) : (
        <span />
      )}
      <Button
        onClick={onContinue}
        disabled={busy || continueDisabled}
        size="lg"
        className="sm:min-w-44"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          (continueIcon ?? null)
        )}
        {continueLabel}
        {!busy && !continueIcon && <ArrowRight className="size-4" aria-hidden />}
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                       step 1 — appointment portal login                    */
/* -------------------------------------------------------------------------- */

function CredentialsStep({
  applicationId,
  hasCredentials,
  busy,
  onContinue,
}: {
  applicationId: Id<"applications">;
  hasCredentials: boolean;
  busy: boolean;
  onContinue: () => void;
}) {
  return (
    <Card className="animate-fade-up gap-0 py-0">
      <div className="space-y-6 p-6 sm:p-7">
        <FormSection
          icon={KeyRound}
          title="Appointment portal login"
          description="We book your appointment date on the official appointment website, so we need your login for it."
        >
          <PortalCredentialsForm target={{ kind: "application", applicationId }} />
        </FormSection>

        {!hasCredentials && (
          <p className="text-xs text-muted-foreground">
            Save your login to continue. We cannot book an appointment without it.
          </p>
        )}

        <StepFooter
          onContinue={onContinue}
          busy={busy}
          continueDisabled={!hasCredentials}
          continueLabel="Continue"
        />
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*                         step 2 — appointment dates                         */
/* -------------------------------------------------------------------------- */

function PreferencesStep({
  applicationId,
  app,
  busy,
  onBack,
  onDirtyChange,
  onSaved,
}: {
  applicationId: Id<"applications">;
  app: NonNullable<DraftData>["application"];
  busy: boolean;
  onBack: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: () => void;
}) {
  const setPreferences = useMutation(api.appointments.setAppointmentPreferences);

  return (
    <Card className="animate-fade-up gap-0 py-0">
      <div className="space-y-6 p-6 sm:p-7">
        <FormSection
          icon={CalendarDays}
          title="Appointment dates"
          description="Pick the days you would like your appointment, and any days you cannot do. A preferred date is not a confirmed appointment. We confirm one and let you know."
        >
          <AppointmentPreferencesForm
            initial={{
              preferredDates: app.appointment?.preferredDates ?? [],
              unavailableDates: app.appointment?.unavailableDates ?? [],
              hasPreviousVisaRejection: app.hasPreviousVisaRejection,
              previousVisaRejectionNote: app.previousVisaRejectionNote,
            }}
            confirmedDate={
              app.appointment?.status === "confirmed"
                ? app.appointment.confirmedDate
                : undefined
            }
            locked={app.appointment?.status === "confirmed"}
            saveLabel="Save and continue"
            onSave={(values) => setPreferences({ applicationId, ...values })}
            onSaved={onSaved}
            onDirtyChange={onDirtyChange}
            secondaryAction={
              <Button variant="ghost" onClick={onBack} disabled={busy}>
                <ArrowLeft className="size-4" aria-hidden />
                Back
              </Button>
            }
          />
        </FormSection>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*                            step 3 — trip details                           */
/* -------------------------------------------------------------------------- */

interface TripState {
  travellerCount: number;
  departureCountry: string;
  travelPurpose: string;
  intendedArrivalDate: string;
  intendedDepartureDate: string;
  previousTravelHistory: string;
  customerPhone: string;
}

function TripStep({
  trip,
  setTrip,
  dateError,
  saving,
  onBack,
  onContinue,
}: {
  trip: TripState;
  setTrip: React.Dispatch<React.SetStateAction<TripState>>;
  dateError: string | null;
  saving: boolean;
  onBack: () => void;
  onContinue: () => void;
}) {
  const purposeId = React.useId();
  const today = startOfToday();

  function set<K extends keyof TripState>(key: K, value: TripState[K]) {
    setTrip((current) => ({ ...current, [key]: value }));
  }

  return (
    <Card className="animate-fade-up gap-0 py-0">
      <div className="space-y-8 p-6 sm:p-7">
        <FormSection
          icon={Plane}
          title="Your trip"
          description="The basics we need to price the booking and prepare your file."
        >
          <FieldGrid>
            <Field
              label="Number of travellers"
              required
              hint="Add each traveller in the next step, where you can also add one more. The total updates with this count."
            >
              <TravellerCounter
                value={trip.travellerCount}
                onChange={(value) => set("travellerCount", value)}
              />
            </Field>

            <Field label="Departure country" hint="Where you are flying from.">
              <CountrySelect
                value={trip.departureCountry}
                onChange={(value) => set("departureCountry", value)}
                placeholder="Select departure country"
              />
            </Field>

            <Field label="Purpose of travel" htmlFor={purposeId}>
              <Select
                value={trip.travelPurpose || undefined}
                onValueChange={(value) => set("travelPurpose", value)}
              >
                <SelectTrigger id={purposeId} className="h-10 w-full">
                  <SelectValue placeholder="Select a purpose" />
                </SelectTrigger>
                <SelectContent>
                  {TRAVEL_PURPOSES.map((purpose) => (
                    <SelectItem key={purpose.value} value={purpose.value}>
                      {purpose.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field
              label="Contact phone"
              hint="We send status updates here on WhatsApp."
            >
              <PhoneField
                value={trip.customerPhone}
                onChange={(value) => set("customerPhone", value)}
              />
            </Field>
          </FieldGrid>
        </FormSection>

        <Separator />

        <FormSection
          icon={CalendarRange}
          title="Travel dates"
          description="Approximate dates are fine — tell us if they change later."
        >
          <FieldGrid>
            <Field
              label="Intended arrival"
              htmlFor="trip-arrival"
              error={dateError ?? undefined}
            >
              <DateField
                id="trip-arrival"
                value={trip.intendedArrivalDate}
                onChange={(value) => set("intendedArrivalDate", value)}
                minDate={today}
                placeholder="Select arrival date"
              />
            </Field>
            <Field label="Intended return">
              <DateField
                value={trip.intendedDepartureDate}
                onChange={(value) => set("intendedDepartureDate", value)}
                minDate={
                  trip.intendedArrivalDate
                    ? new Date(`${trip.intendedArrivalDate}T00:00:00`)
                    : today
                }
                placeholder="Select return date"
              />
            </Field>
          </FieldGrid>
        </FormSection>

        <Separator />

        <FormSection
          icon={History}
          title="Travel history"
          description="Optional, but a complete history helps consulates decide faster."
        >
          <div className="space-y-5">
            <Field
              label="Countries visited in the last five years"
              hint="A short list is enough — no dates needed."
            >
              <Textarea
                rows={3}
                value={trip.previousTravelHistory}
                onChange={(event) => set("previousTravelHistory", event.target.value)}
                placeholder="Thailand, Singapore, United Arab Emirates…"
              />
            </Field>

          </div>
        </FormSection>

        <StepFooter onBack={onBack} onContinue={onContinue} busy={saving} />
      </div>
    </Card>
  );
}

function TravellerCounter({
  value,
  onChange,
  id,
}: {
  value: number;
  onChange: (value: number) => void;
  id?: string;
}) {
  const clamp = (next: number) =>
    Math.max(1, Math.min(MAX_TRAVELLERS, next));

  return (
    <div className="flex h-10 w-full items-center justify-between rounded-lg border border-input bg-card px-1.5 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/20">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Remove a traveller"
        disabled={value <= 1}
        onClick={() => onChange(clamp(value - 1))}
      >
        <span aria-hidden className="text-base leading-none">
          −
        </span>
      </Button>
      <input
        id={id}
        type="number"
        min={1}
        max={MAX_TRAVELLERS}
        value={value}
        aria-label="Number of travellers"
        onChange={(event) => onChange(clamp(Number(event.target.value) || 1))}
        className="w-full [appearance:textfield] bg-transparent text-center text-sm font-medium tabular-nums outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Add a traveller"
        disabled={value >= MAX_TRAVELLERS}
        onClick={() => onChange(clamp(value + 1))}
      >
        <span aria-hidden className="text-base leading-none">
          +
        </span>
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                            step 2 — travellers                             */
/* -------------------------------------------------------------------------- */

function TravellersStep({
  applicationId,
  applicants,
  travellerCount,
  requiredFields,
  busy,
  onBack,
  onContinue,
  onTravellerCountChange,
}: {
  applicationId: Id<"applications">;
  applicants: Doc<"applicants">[];
  travellerCount: number;
  requiredFields: Set<string>;
  busy: boolean;
  onBack: () => void;
  onContinue: () => void;
  onTravellerCountChange: (next: number) => Promise<void>;
}) {
  const removeApplicant = useMutation(api.applicants.remove);
  const [adding, setAdding] = useState(applicants.length === 0);
  const [open, setOpen] = useState<string>(() =>
    applicants.length === 0 ? "new" : `applicant-${applicants[0]._id}`,
  );
  const [removing, setRemoving] = useState<Id<"applicants"> | null>(null);
  const [resizing, setResizing] = useState(false);
  /**
   * Whether the open "new traveller" form is the reason the party grew.
   *
   * Pressing "Add another traveller" raises the count — and so the price —
   * before the form is filled in. If that form is then cancelled, the raise
   * has to come back off, or the customer is quoted for a traveller who was
   * never entered.
   */
  const [raisedForAdd, setRaisedForAdd] = useState(false);

  /** Spare slots already paid for by the count declared on step 1. */
  const remaining = travellerCount - applicants.length;
  const full = remaining <= 0;
  const atCeiling = travellerCount >= MAX_TRAVELLERS && full;

  /**
   * Add a traveller, growing the party if it is already full.
   *
   * The count is no longer a ceiling the customer has to go back a step to
   * raise. A family that booked for two and then brought the grandparents
   * presses this twice; the price follows, because the count is written
   * through the server, which reprices from the catalogue row.
   */
  async function handleAdd() {
    let raised = false;
    if (full) {
      if (travellerCount >= MAX_TRAVELLERS) return;
      setResizing(true);
      try {
        await onTravellerCountChange(travellerCount + 1);
        raised = true;
      } catch {
        return; // The parent has already explained the failure.
      } finally {
        setResizing(false);
      }
    }
    setRaisedForAdd(raised);
    setAdding(true);
    setOpen("new");
  }

  /** Close the new-traveller form, undoing the raise it was opened with. */
  async function handleCancelAdd() {
    setAdding(false);
    if (!raisedForAdd) return;
    setRaisedForAdd(false);
    await onTravellerCountChange(travellerCount - 1).catch(() => {
      // Already reported, and the count stays where the server has it.
    });
  }

  async function handleRemove(applicantId: Id<"applicants">) {
    setRemoving(applicantId);
    try {
      await removeApplicant({ applicationId, applicantId });
      // If the list was the thing setting the party size, it keeps setting
      // it — otherwise someone who added a fourth traveller by mistake would
      // be billed for four until they walked back to step 1. A count the
      // customer declared and has not yet filled is left alone: that is
      // still what they told us.
      if (full && travellerCount > 1) {
        await onTravellerCountChange(applicants.length - 1);
      }
      toast.success("Traveller removed.");
    } catch (error) {
      toast.error(
        friendlyError(error, "Could not remove this traveller."),
      );
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Card className="animate-fade-up gap-0 py-0">
      <div className="space-y-6 p-6 sm:p-7">
        <FormSection
          icon={Users}
          title="Travellers"
          description="Enter each traveller's details exactly as they appear in their passport."
          aside={
            <Badge
              variant="outline"
              className={cn(
                "font-normal",
                applicants.length >= travellerCount &&
                  "border-success/30 bg-success-soft text-success",
              )}
            >
              {applicants.length} of {travellerCount} added
            </Badge>
          }
        />

        {applicants.length === 0 && !adding && (
          <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-10 text-center">
            <User className="mx-auto mb-3 size-6 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">No travellers yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              Add at least one traveller to continue. You can add the rest later.
            </p>
            <Button className="mt-5" onClick={handleAdd} disabled={resizing}>
              <Plus className="size-4" aria-hidden />
              Add traveller
            </Button>
          </div>
        )}

        {(applicants.length > 0 || adding) && (
          <Accordion
            type="single"
            collapsible
            value={open}
            onValueChange={setOpen}
            className="space-y-3"
          >
            {applicants.map((applicant, index) => {
              const missing = missingFor(applicant, requiredFields);
              const name = `${applicant.firstName} ${applicant.lastName}`.trim();
              return (
                <AccordionItem
                  key={applicant._id}
                  value={`applicant-${applicant._id}`}
                  className="overflow-hidden rounded-xl border border-border bg-card last:border-b"
                >
                  <AccordionTrigger className="px-4 py-3.5 hover:no-underline">
                    <div className="flex min-w-0 flex-1 items-center gap-3 pr-3">
                      <span
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                          missing.length === 0
                            ? "bg-success-soft text-success"
                            : "bg-surface-strong text-muted-foreground",
                        )}
                      >
                        {missing.length === 0 ? (
                          <Check className="size-4" aria-hidden />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <div className="min-w-0 text-left">
                        <p className="truncate text-sm font-medium">
                          {name || `Traveller ${index + 1}`}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {missing.length === 0
                            ? applicant.passportNumber
                              ? `Passport ${applicant.passportNumber}`
                              : "All required details complete"
                            : `${missing.length} ${missing.length === 1 ? "detail" : "details"} still needed`}
                        </p>
                      </div>
                      {applicant.isPrimary && (
                        <Badge variant="outline" className="ml-auto hidden font-normal sm:inline-flex">
                          Primary
                        </Badge>
                      )}
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="border-t border-border px-4 pb-5 pt-5">
                    <ApplicantForm
                      applicationId={applicationId}
                      applicant={applicant}
                      requiredFields={requiredFields}
                      missing={missing}
                      footer={
                        !applicant.isPrimary && (
                          <ConfirmDialog
                            title="Remove this traveller?"
                            description={`${name || "This traveller"} and any documents uploaded for them will be removed from the booking.`}
                            confirmLabel="Remove traveller"
                            destructive
                            onConfirm={() => handleRemove(applicant._id)}
                            trigger={
                              <Button
                                type="button"
                                variant="ghost"
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={removing === applicant._id}
                              >
                                <Trash2 className="size-4" aria-hidden />
                                Remove
                              </Button>
                            }
                          />
                        )
                      }
                    />
                  </AccordionContent>
                </AccordionItem>
              );
            })}

            {adding && (
              <AccordionItem
                value="new"
                className="overflow-hidden rounded-xl border border-primary/40 bg-card last:border-b"
              >
                <AccordionTrigger className="px-4 py-3.5 hover:no-underline">
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 items-center justify-center rounded-full bg-brand-tint text-brand-deep">
                      <Plus className="size-4" aria-hidden />
                    </span>
                    <p className="text-sm font-medium">New traveller</p>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="border-t border-border px-4 pb-5 pt-5">
                  <ApplicantForm
                    applicationId={applicationId}
                    requiredFields={requiredFields}
                    onSaved={() => {
                      setAdding(false);
                      // The raise is now backed by a real traveller.
                      setRaisedForAdd(false);
                    }}
                    footer={
                      <Button type="button" variant="ghost" onClick={handleCancelAdd}>
                        Cancel
                      </Button>
                    }
                  />
                </AccordionContent>
              </AccordionItem>
            )}
          </Accordion>
        )}

        {!adding && applicants.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={handleAdd} disabled={resizing || atCeiling}>
              {resizing ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Plus className="size-4" aria-hidden />
              )}
              Add another traveller
            </Button>
            <p className="text-xs text-muted-foreground">
              {atCeiling ? (
                <>
                  {MAX_TRAVELLERS} travellers is the most this form takes — talk
                  to our team for a larger group.
                </>
              ) : remaining > 0 ? (
                <>
                  {remaining} more {remaining === 1 ? "traveller" : "travellers"} to
                  add before you can submit.
                </>
              ) : (
                <>
                  Everyone on this booking is listed. Adding another updates
                  the total.
                </>
              )}
            </p>
          </div>
        )}

        <StepFooter onBack={onBack} onContinue={onContinue} busy={busy} />
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*                            step 3 — documents                              */
/* -------------------------------------------------------------------------- */

type Checklist = FunctionReturnType<typeof api.documents.listByApplication>;

function DocumentsStep({
  applicationId,
  checklist,
  canUpload,
  busy,
  onBack,
  onContinue,
}: {
  applicationId: Id<"applications">;
  checklist: Checklist | undefined;
  canUpload: boolean;
  busy: boolean;
  onBack: () => void;
  onContinue: () => void;
}) {
  const uploader = useDocumentUpload({ applicationId });

  if (checklist === undefined) {
    return (
      <Card className="animate-fade-up">
        <CardContent className="space-y-3">
          <div className="h-4 w-48 animate-pulse rounded bg-muted" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-muted" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-muted" />
        </CardContent>
      </Card>
    );
  }

  const mandatory = checklist.checklist.filter((item) => item.isMandatory);
  const mandatoryDone = mandatory.filter((item) => item.document).length;
  const percent =
    mandatory.length === 0 ? 100 : Math.round((mandatoryDone / mandatory.length) * 100);

  return (
    <Card className="animate-fade-up gap-0 py-0">
      <div className="space-y-6 p-6 sm:p-7">
        <FormSection
          icon={FileText}
          title="Documents"
          description="Clear photos or scans are fine. Each file is stored privately and only visible to you and our team."
        />

        {mandatory.length > 0 && (
          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-3 text-sm">
              <p className="font-medium">Required documents</p>
              <p className="tabular-nums text-muted-foreground">
                {mandatoryDone} of {mandatory.length}
              </p>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-strong">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-500 ease-out",
                  percent === 100 ? "bg-success" : "bg-primary",
                )}
                style={{ width: `${Math.max(percent, 2)}%` }}
                role="progressbar"
                aria-valuenow={mandatoryDone}
                aria-valuemin={0}
                aria-valuemax={mandatory.length}
                aria-label="Required documents uploaded"
              />
            </div>
          </div>
        )}

        {checklist.checklist.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-10 text-center">
            <FileText className="mx-auto mb-3 size-6 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">No documents needed yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              This visa service has no document checklist. If our team needs anything
              later, it will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {checklist.checklist.map((item) => {
              const slot = `${item.documentKey}:${item.applicantId ?? "general"}`;
              return (
                <div
                  key={slot}
                  className={cn(
                    "rounded-xl border bg-card p-4 transition-colors",
                    item.document ? "border-success/30" : "border-border",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 gap-3">
                      <span
                        className={cn(
                          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                          item.document
                            ? "bg-success-soft text-success"
                            : "bg-surface text-muted-foreground",
                        )}
                      >
                        {item.document ? (
                          <Check className="size-4" aria-hidden />
                        ) : (
                          <FileText className="size-4" aria-hidden />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {item.label}
                          {item.isMandatory && (
                            <span className="ml-1 text-destructive" aria-label="required">
                              *
                            </span>
                          )}
                        </p>
                        {item.applicantName && (
                          <p className="text-xs text-muted-foreground">
                            For {item.applicantName}
                          </p>
                        )}
                        {item.description && (
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>
                    {item.document ? (
                      <DocumentStatusBadge status={item.document.status} />
                    ) : (
                      <Badge variant="outline" className="font-normal text-muted-foreground">
                        Not uploaded
                      </Badge>
                    )}
                  </div>

                  {item.document && (
                    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-surface px-3 py-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {item.document.fileName}
                      </span>
                      <span aria-hidden>·</span>
                      <span>{formatBytes(item.document.size)}</span>
                      {item.document.reviewNote && (
                        <>
                          <span aria-hidden>·</span>
                          <span>{item.document.reviewNote}</span>
                        </>
                      )}
                    </p>
                  )}

                  {canUpload && (
                    <FileDropzone
                      className="mt-3"
                      compact
                      uploads={uploader.uploads.filter((upload) =>
                        upload.id.startsWith(`${slot}:`),
                      )}
                      onRemove={uploader.removeUpload}
                      disabled={uploader.isUploading}
                      allowedMimeTypes={item.allowedMimeTypes}
                      maxSizeBytes={item.maxSizeBytes}
                      label={
                        item.document ? `Replace ${item.label}` : `Upload ${item.label}`
                      }
                      onFiles={(files) => {
                        const file = files[0];
                        if (!file) return;
                        void uploader.upload(file, {
                          documentKey: item.documentKey,
                          label: item.label,
                          applicantId: item.applicantId,
                          constraints: {
                            allowedMimeTypes: item.allowedMimeTypes,
                            maxSizeBytes: item.maxSizeBytes,
                          },
                        });
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!canUpload && (
          <p className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-foreground">
            This booking is no longer accepting uploads. Contact the VisaDrive team
            if you need to send a document.
          </p>
        )}

        <StepFooter onBack={onBack} onContinue={onContinue} busy={busy} />
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*                             step 4 — review                                */
/* -------------------------------------------------------------------------- */

function ReviewStep({
  app,
  credentials,
  trip,
  applicants,
  requiredFields,
  checklist,
  pricing,
  termsAccepted,
  setTermsAccepted,
  termsError,
  submitting,
  busy,
  onEdit,
  onSubmit,
}: {
  app: NonNullable<DraftData>["application"];
  credentials: FunctionReturnType<typeof api.appointmentCredentials.getSummary> | undefined;
  trip: TripState;
  applicants: Doc<"applicants">[];
  requiredFields: Set<string>;
  checklist: Checklist | undefined;
  pricing: PriceBreakdown;
  termsAccepted: boolean;
  setTermsAccepted: (value: boolean) => void;
  termsError: boolean;
  submitting: boolean;
  busy: boolean;
  onEdit: (step: number) => void;
  onSubmit: () => void;
}) {
  const mandatory = checklist?.checklist.filter((item) => item.isMandatory) ?? [];
  const mandatoryMissing = mandatory.filter((item) => !item.document);
  const travellersMissing = applicants.filter(
    (applicant) => missingFor(applicant, requiredFields).length > 0,
  );
  const travellersShort = applicants.length < trip.travellerCount;

  const purposeLabel =
    TRAVEL_PURPOSES.find((purpose) => purpose.value === trip.travelPurpose)?.label ??
    (trip.travelPurpose || "Not provided");

  const blockers =
    travellersShort || travellersMissing.length > 0 || mandatoryMissing.length > 0;

  const preferredDates = app.appointment?.preferredDates ?? [];
  const unavailableDates = app.appointment?.unavailableDates ?? [];

  return (
    <div className="animate-fade-up space-y-6">
      <Card className="gap-0 py-0">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection
            icon={KeyRound}
            title="Appointment portal login"
            aside={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(STEP.CREDENTIALS)}
                disabled={busy}
              >
                Edit
              </Button>
            }
          >
            {credentials?.exists ? (
              <dl className="grid gap-4 sm:grid-cols-2">
                <Summary label="Login ID" value={credentials.loginIdHint ?? "Saved"} />
                <Summary label="Password and security answers" value="Saved, hidden" />
              </dl>
            ) : (
              <p className="text-sm text-warning">
                No appointment portal login saved yet.
              </p>
            )}
          </FormSection>
        </div>
      </Card>

      <Card className="gap-0 py-0">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection
            icon={CalendarDays}
            title="Appointment dates"
            aside={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(STEP.PREFERENCES)}
                disabled={busy}
              >
                Edit
              </Button>
            }
          >
            <dl className="grid gap-4 sm:grid-cols-2">
              <Summary
                label="Preferred dates"
                value={
                  preferredDates.length > 0
                    ? preferredDates.map((d) => formatDate(d)).join(", ")
                    : "None chosen yet"
                }
              />
              <Summary
                label="Unavailable dates"
                value={
                  unavailableDates.length > 0
                    ? unavailableDates.map((d) => formatDate(d)).join(", ")
                    : "None"
                }
              />
              <Summary
                label="Previous visa refusal"
                value={
                  app.hasPreviousVisaRejection === undefined
                    ? "Not answered"
                    : app.hasPreviousVisaRejection
                      ? `Yes${app.previousVisaRejectionNote ? `: ${app.previousVisaRejectionNote}` : ""}`
                      : "No"
                }
              />
            </dl>
            {preferredDates.length === 0 && (
              <p className="mt-3 text-xs text-warning">
                Choose at least one preferred date before you submit.
              </p>
            )}
          </FormSection>
        </div>
      </Card>

      <Card className="gap-0 py-0">
        <div className="space-y-6 p-6 sm:p-7">
          <FormSection
            icon={Plane}
            title="Trip details"
            aside={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(STEP.TRIP)}
                disabled={busy}
              >
                Edit
              </Button>
            }
          >
            <dl className="grid gap-4 sm:grid-cols-2">
              <Summary label="Visa service" value={app.visaProductName} />
              <Summary label="Destination" value={app.destinationName} />
              <Summary
                label="Travellers"
                value={`${trip.travellerCount} ${trip.travellerCount === 1 ? "traveller" : "travellers"}`}
              />
              <Summary label="Purpose of travel" value={purposeLabel} />
              <Summary
                label="Departure country"
                value={trip.departureCountry || "Not provided"}
              />
              <Summary label="Contact phone" value={trip.customerPhone || "Not provided"} />
              <Summary
                label="Travel dates"
                value={
                  trip.intendedArrivalDate || trip.intendedDepartureDate
                    ? `${formatDate(fromDateInput(trip.intendedArrivalDate))} – ${formatDate(fromDateInput(trip.intendedDepartureDate))}`
                    : "Not provided"
                }
              />
            </dl>
          </FormSection>
        </div>
      </Card>

      <Card className="gap-0 py-0">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection
            icon={Users}
            title="Travellers"
            description={`${applicants.length} of ${trip.travellerCount} added`}
            aside={
              <Button variant="ghost" size="sm" onClick={() => onEdit(STEP.TRAVELLERS)} disabled={busy}>
                Edit
              </Button>
            }
          />

          {applicants.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-muted-foreground">
              No travellers added yet.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {applicants.map((applicant) => {
                const missing = missingFor(applicant, requiredFields);
                return (
                  <li
                    key={applicant._id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <span className="font-medium">
                      {`${applicant.firstName} ${applicant.lastName}`.trim()}
                    </span>
                    {missing.length === 0 ? (
                      <span className="flex items-center gap-1.5 text-xs text-success">
                        <Check className="size-3.5" aria-hidden />
                        Complete
                      </span>
                    ) : (
                      <span className="text-xs text-warning">
                        Missing: {missing.map(fieldLabel).join(", ")}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {travellersShort && (
            <p className="text-xs text-warning">
              You selected {trip.travellerCount} travellers but added{" "}
              {applicants.length}. Add the rest, or reduce the count in trip details.
            </p>
          )}
        </div>
      </Card>

      <Card className="gap-0 py-0">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection
            icon={FileText}
            title="Documents"
            description={
              mandatory.length === 0
                ? "No required documents for this service."
                : `${mandatory.length - mandatoryMissing.length} of ${mandatory.length} required documents uploaded`
            }
            aside={
              <Button variant="ghost" size="sm" onClick={() => onEdit(STEP.DOCUMENTS)} disabled={busy}>
                Edit
              </Button>
            }
          />

          {mandatoryMissing.length > 0 && (
            <ul className="space-y-1.5 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm">
              {mandatoryMissing.map((item) => (
                <li
                  key={`${item.documentKey}-${item.applicantId ?? "general"}`}
                  className="text-foreground"
                >
                  {item.label}
                  {item.applicantName ? ` — ${item.applicantName}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <Card className="gap-0 py-0">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection icon={CreditCard} title="What you will pay" />

          <p className="text-sm text-muted-foreground">
            Nothing is charged now. Payment opens after your appointment date is
            confirmed.
          </p>

          <dl className="space-y-2.5 text-sm">
            <ReviewLine
              label="Government fee"
              value={formatMoney(pricing.governmentFee, pricing.currency)}
            />
            <ReviewLine
              label="Service fee"
              value={formatMoney(pricing.serviceFee, pricing.currency)}
            />
            {pricing.additionalCharges > 0 && (
              <ReviewLine
                label="Additional charges"
                value={formatMoney(pricing.additionalCharges, pricing.currency)}
              />
            )}
            {pricing.taxPercent > 0 && (
              <ReviewLine
                label={`Tax (${pricing.taxPercent}%)`}
                value={formatMoney(pricing.taxAmount, pricing.currency)}
              />
            )}
            <Separator />
            <div className="flex items-baseline justify-between">
              <dt className="font-medium">Total</dt>
              <dd className="text-xl font-semibold tabular-nums tracking-tight">
                {formatMoney(pricing.total, pricing.currency)}
              </dd>
            </div>
          </dl>

          <div className="flex items-start gap-3 rounded-xl border border-border bg-surface p-4">
            <Checkbox
              id="terms"
              checked={termsAccepted}
              onCheckedChange={(value) => setTermsAccepted(value === true)}
              aria-invalid={termsError ? true : undefined}
              aria-describedby={termsError ? "terms-error" : undefined}
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <Label htmlFor="terms" className="text-[13px] font-medium">
                I accept the terms and conditions
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">
                You confirm the information provided is accurate and authorise VisaDrive
                to process this booking. Read our{" "}
                <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">
                  terms
                </Link>{" "}
                and{" "}
                <Link href="/refund-policy" className="underline underline-offset-2 hover:text-foreground">
                  refund policy
                </Link>
                .
              </p>
            </div>
          </div>

          <FieldError
            id="terms"
            message={
              termsError ? "Please accept the terms and conditions to submit." : undefined
            }
          />

          {blockers && (
            <p className="text-xs text-muted-foreground">
              You can still submit — we will check everything and come back to you if
              anything is missing.
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="ghost" onClick={() => onEdit(STEP.DOCUMENTS)} disabled={busy}>
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </Button>
            <Button
              size="lg"
              className="sm:min-w-52"
              onClick={onSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4" aria-hidden />
              )}
              {submitting ? "Submitting…" : "Submit booking"}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-eyebrow">{label}</dt>
      <dd className="mt-1 text-sm font-medium">{value}</dd>
    </div>
  );
}

function ReviewLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                              confirmation                                  */
/* -------------------------------------------------------------------------- */

function SubmittedScreen({
  applicationId,
  referenceId,
  status,
  customerName,
  customerEmail,
  customerPhone,
  visaProductName,
  destinationName,
  travellerCount,
  preferredDates,
}: {
  applicationId: Id<"applications">;
  referenceId: string;
  status: Doc<"applications">["status"];
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  visaProductName: string;
  destinationName: string;
  travellerCount: number;
  preferredDates: number[];
}) {
  const firstName = customerName.trim().split(/\s+/)[0] ?? "";
  const nextSteps = [
    {
      title: "We confirm your appointment date",
      body: "We check your preferred dates against what is available and confirm one. A preferred date is not a confirmed appointment.",
    },
    {
      title: "Payment opens after confirmation",
      body: "You pay once your date is confirmed. We will notify you, and the pay button appears on your booking.",
    },
    {
      title: "Track every status change",
      body: "Your booking timeline updates as we lodge, follow up and return your passport.",
    },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-4">
      <Confetti />

      <div className="flex flex-col items-center text-center">
        <span className="animate-success-pop flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
          <Check className="size-8" aria-hidden strokeWidth={2.5} />
        </span>
        <p className="animate-fade-up mt-5 text-eyebrow text-success">
          Booking submitted
        </p>
        <h1 className="animate-fade-up mt-2 text-3xl font-semibold tracking-tight text-balance">
          {firstName ? `Thank you, ${firstName}!` : "Thank you!"}
        </h1>
        <p className="animate-fade-up mt-2.5 max-w-md leading-relaxed text-muted-foreground">
          Pending appointment confirmation. We will notify you when your date is
          confirmed, and payment opens then. Keep your reference handy, it identifies
          this booking in every message from us.
        </p>
      </div>

      <Card className="animate-fade-up gap-0 py-0">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-5">
          <div>
            <p className="text-eyebrow">Reference</p>
            <p className="mt-1 font-mono text-lg font-semibold tracking-tight">
              {referenceId}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ApplicationStatusBadge status={status} audience="customer" />
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="print:hidden"
            >
              <Printer className="size-4" aria-hidden />
              Print
            </Button>
          </div>
        </div>

        <dl className="grid gap-4 p-5 sm:grid-cols-2">
          <Summary label="Visa service" value={visaProductName} />
          <Summary label="Destination" value={destinationName} />
          <Summary
            label="Travellers"
            value={`${travellerCount} ${travellerCount === 1 ? "traveller" : "travellers"}`}
          />
          <Summary
            label="Preferred appointment dates"
            value={
              preferredDates.length > 0
                ? preferredDates.map((d) => formatDate(d)).join(", ")
                : "None chosen"
            }
          />
          <Summary label="Name" value={customerName} />
          <Summary label="Email" value={customerEmail} />
          {customerPhone && <Summary label="Phone" value={customerPhone} />}
        </dl>
      </Card>

      <Card className="gap-0 py-0">
        <CardHeader className="p-5 pb-0">
          <CardTitle className="text-base">What happens next</CardTitle>
        </CardHeader>
        <CardContent className="p-5">
          <ol className="space-y-4">
            {nextSteps.map((stage, index) => (
              <li key={stage.title} className="flex gap-3.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold text-muted-foreground">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{stage.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                    {stage.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-2 pb-4 sm:flex-row-reverse print:hidden">
        <Button asChild size="lg" className="sm:flex-1">
          <Link href={`/dashboard/applications/${applicationId}`}>
            View my booking
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="sm:flex-1">
          <Link href="/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
