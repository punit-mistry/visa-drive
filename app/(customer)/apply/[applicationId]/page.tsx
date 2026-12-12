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
  Check,
  CheckCircle2,
  CreditCard,
  Loader2,
  Plus,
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
import { Stepper } from "@/components/booking/stepper";
import { StepHeading } from "@/components/booking/step-heading";
import { StepTransition } from "@/components/booking/step-transition";
import { ActionBar } from "@/components/booking/action-bar";
import { BookingSummary } from "@/components/customer/booking-summary";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { FormSection } from "@/components/shared/form-field";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DetailSkeleton, ErrorState } from "@/components/shared/states";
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
  missingFor,
} from "@/components/application/applicant-form";
import { IncompleteChecklist } from "@/components/shared/incomplete-checklist";
import { FieldError } from "@/components/shared/form-field";
import { AppointmentPreferencesForm } from "@/components/booking/appointment-preferences-form";

/**
 * The booking wizard.
 *
 * Three steps: appointment dates, travellers, review and submit. The price and
 * the chosen service stay pinned to the side the whole way through. The
 * appointment-portal login, trip details and documents are deliberately NOT
 * asked here: they are a "Next steps" checklist on the booking page after
 * submission, so the wizard only collects what staff need to pick a date.
 */

/**
 * The largest party the wizard will take, matching the clamp in
 * `applications.createDraft` and `applications.saveDraftStep`. Anything above
 * this is a group booking, which goes through the team rather than the form.
 */
const MAX_TRAVELLERS = 20;

/** Named so a re-order cannot leave a stale numeric literal behind. */
const STEP = {
  DATES: 1,
  TRAVELLERS: 2,
  REVIEW: 3,
} as const;

const STEPS = [
  { id: STEP.DATES, label: "Dates" },
  { id: STEP.TRAVELLERS, label: "Travellers" },
  { id: STEP.REVIEW, label: "Review & submit" },
];

/**
 * The step a saved draft resumes on. Values are 1 dates, 2 travellers,
 * 3 review. A draft saved by the older six-step wizard can hold 4-6; those
 * land on Review, which lists anything still missing with an Edit button.
 */
function visibleStep(saved: number | undefined): number {
  return Math.max(STEP.DATES, Math.min(Math.floor(saved ?? 1), STEP.REVIEW));
}

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

type DraftData = FunctionReturnType<typeof api.applications.getDraft>;

export default function DraftWizardPage() {
  const applicationId = param(useParams().applicationId) as Id<"applications">;
  const router = useRouter();
  const draft = useQuery(api.applications.getDraft, { applicationId });
  // Held here, not in the wizard: once the submit lands the draft query flips
  // to "not a draft" and the wizard unmounts, while the redirect to the
  // booking page is still in flight. A skeleton covers that gap.
  const [submitted, setSubmitted] = useState(false);

  if (draft === undefined) return <DetailSkeleton />;
  if (draft === null) {
    return (
      <ErrorState
        title="Draft not found"
        description="This booking does not exist or you do not have access to it."
      />
    );
  }

  if (submitted) return <DetailSkeleton />;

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
      onSubmitted={() => setSubmitted(true)}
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
  onSubmitted: () => void;
}) {
  const router = useRouter();
  const prefsDirtyRef = React.useRef(false);
  const saveStep = useMutation(api.applications.saveDraftStep);
  const submit = useMutation(api.applications.submit);
  const app = draft.application;
  const product = draft.product;

  const [step, setStep] = useState(() => visibleStep(app.currentStep));
  // Stepping back must not lock the way forward through steps already seen.
  const [maxReached, setMaxReached] = useState(step);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [incomplete, setIncomplete] = useState<IncompleteApplication | null>(null);
  const [termsTried, setTermsTried] = useState(false);
  const [travellerCount, setTravellerCountState] = useState(app.travellerCount);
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
      travellerCount,
      promoPrice: product.promoPrice,
      promoEndsAt: product.promoEndsAt,
    });
  }, [product, travellerCount, app.pricing]);

  async function saveAndExit() {
    setSaving(true);
    try {
      await saveStep({ applicationId, step, patch: {} });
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
   * Change the party size from the travellers step.
   *
   * Someone who finds a fourth person is coming should not have to walk back
   * a step to say so. It writes through `saveDraftStep`, which recomputes the
   * price from the catalogue row — the count is a price input, so it can never
   * be changed locally and left for the server to believe later.
   */
  async function setTravellerCount(next: number) {
    const clamped = Math.max(1, Math.min(Math.floor(next), MAX_TRAVELLERS));
    if (clamped === travellerCount) return;

    const previous = travellerCount;
    // Optimistic, so the price rail and the count move with the button rather
    // than a round trip later; rolled back if the write fails.
    setTravellerCountState(clamped);
    try {
      await saveStep({ applicationId, patch: { travellerCount: clamped } });
    } catch (error) {
      setTravellerCountState(previous);
      toast.error(
        friendlyError(error, "Could not update the number of travellers."),
      );
      throw error;
    }
  }

  async function goToStep(nextStep: number, opts?: { discardDates?: boolean }) {
    // Unsaved dates live in the dates form; leaving would drop them.
    if (
      step === STEP.DATES &&
      nextStep !== step &&
      prefsDirtyRef.current &&
      !opts?.discardDates &&
      !window.confirm("You have unsaved changes to your dates. Leave without saving?")
    ) {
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
      onSubmitted();
      toast.success(
        `Booking ${result.referenceId} submitted. A few next steps are waiting on your booking page.`,
      );
      router.push(`/dashboard/applications/${applicationId}`);
      return;
    } catch (error) {
      const details = parseIncompleteApplication(error);
      if (details) {
        setIncomplete(details);
        const needsDates = details.problems.some(isPreferredDateProblem);
        const otherProblems = details.problems.some((p) => !isPreferredDateProblem(p));
        if (needsDates && details.travellers.length === 0 && !otherProblems) {
          setStep(STEP.DATES);
        } else if (details.travellers.length > 0 || otherProblems) {
          setStep(STEP.TRAVELLERS);
        } else {
          setStep(STEP.DATES);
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
    <div className="space-y-8">
      <PageHeader
        title="Complete your booking"
        description={`${app.referenceId} · ${app.visaProductName} · ${app.destinationName}`}
        breadcrumbs={[
          { label: "Bookings", href: "/dashboard/applications" },
          { label: "Draft" },
        ]}
        actions={
          <>
            <SaveStatus dirty={false} saving={saving} savedAt={app.lastAutosaveAt} />
            <Button variant="outline" onClick={saveAndExit} disabled={busy}>
              <Save className="size-4" aria-hidden />
              Save and exit
            </Button>
          </>
        }
      />

      <div className="mx-auto w-full max-w-2xl rounded-3xl border border-border bg-card px-6 py-5">
        <Stepper
          steps={STEPS}
          current={step}
          completed={(id) => id < maxReached}
          canSelect={(id) => id <= maxReached}
          disabled={busy}
          onSelect={(id) => {
            if (id !== step) void goToStep(id);
          }}
        />
      </div>

      {liveIncomplete && (
        <IncompleteChecklist
          info={liveIncomplete}
          onFix={() => {
            void goToStep(STEP.TRAVELLERS);
          }}
          onFixDates={() => {
            void goToStep(STEP.DATES);
          }}
        />
      )}

      <div className="mx-auto w-full max-w-2xl space-y-8">
        <StepTransition stepKey={step}>
        <div className="min-w-0 space-y-6">
          {step === STEP.DATES && (
            <PreferencesStep
              applicationId={applicationId}
              app={app}
              onDirtyChange={(dirty) => {
                prefsDirtyRef.current = dirty;
              }}
              onSaved={() => {
                prefsDirtyRef.current = false;
                void goToStep(STEP.TRAVELLERS, { discardDates: true });
              }}
            />
          )}

          {step === STEP.TRAVELLERS && (
            <TravellersStep
              applicationId={applicationId}
              applicants={draft.applicants}
              travellerCount={travellerCount}
              requiredFields={requiredFields}
              busy={busy}
              onBack={() => goToStep(STEP.DATES)}
              onContinue={() => goToStep(STEP.REVIEW)}
              onTravellerCountChange={setTravellerCount}
            />
          )}

          {step === STEP.REVIEW && (
            <ReviewStep
              app={app}
              applicants={draft.applicants}
              requiredFields={requiredFields}
              travellerCount={travellerCount}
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
        </StepTransition>

        <div>
          <BookingSummary
            visaProductName={app.visaProductName}
            destinationName={app.destinationName}
            destinationCountryCode={draft.destination?.countryCode}
            visaType={product?.visaType}
            travellerCount={travellerCount}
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
    <ActionBar>
      {onBack ? (
        <Button variant="ghost" className="rounded-full" onClick={onBack} disabled={busy}>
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
        className="rounded-full sm:min-w-44"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          (continueIcon ?? null)
        )}
        {continueLabel}
        {!busy && !continueIcon && <ArrowRight className="size-4" aria-hidden />}
      </Button>
    </ActionBar>
  );
}

/* -------------------------------------------------------------------------- */
/*                         step 1 — appointment dates                         */
/* -------------------------------------------------------------------------- */

function PreferencesStep({
  applicationId,
  app,
  onDirtyChange,
  onSaved,
}: {
  applicationId: Id<"applications">;
  app: NonNullable<DraftData>["application"];
  onDirtyChange: (dirty: boolean) => void;
  onSaved: () => void;
}) {
  const setPreferences = useMutation(api.appointments.setAppointmentPreferences);

  return (
    <Card className="gap-0 rounded-3xl py-0 shadow-none">
      <div className="space-y-6 p-6 sm:p-7">
        <StepHeading
          title="When suits you?"
          description="Pick the days that suit you. We confirm one and let you know."
        />
        <div>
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
            pinnedActions
            onSave={(values) => setPreferences({ applicationId, ...values })}
            onSaved={onSaved}
            onDirtyChange={onDirtyChange}
          />
        </div>
      </div>
    </Card>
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
    <Card className="gap-0 rounded-3xl py-0 shadow-none">
      <div className="space-y-6 p-6 sm:p-7">
        <StepHeading
          title="Who is travelling?"
          description="Enter names and details exactly as on the passport."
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
/*                         step 3 — review & submit                           */
/* -------------------------------------------------------------------------- */

function ReviewStep({
  app,
  applicants,
  requiredFields,
  travellerCount,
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
  applicants: Doc<"applicants">[];
  requiredFields: Set<string>;
  travellerCount: number;
  pricing: PriceBreakdown;
  termsAccepted: boolean;
  setTermsAccepted: (value: boolean) => void;
  termsError: boolean;
  submitting: boolean;
  busy: boolean;
  onEdit: (step: number) => void;
  onSubmit: () => void;
}) {
  const travellersMissing = applicants.filter(
    (applicant) => missingFor(applicant, requiredFields).length > 0,
  );
  const travellersShort = applicants.length < travellerCount;
  const blockers = travellersShort || travellersMissing.length > 0;

  const preferredDates = app.appointment?.preferredDates ?? [];
  const unavailableDates = app.appointment?.unavailableDates ?? [];

  return (
    <div className="space-y-6">
      <Card className="gap-0 rounded-3xl py-0 shadow-none">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection
            icon={CalendarDays}
            title="Appointment dates"
            aside={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(STEP.DATES)}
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

      <Card className="gap-0 rounded-3xl py-0 shadow-none">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection
            icon={Users}
            title="Travellers"
            description={`${applicants.length} of ${travellerCount} added`}
            aside={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onEdit(STEP.TRAVELLERS)}
                disabled={busy}
              >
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
              You selected {travellerCount} travellers but added {applicants.length}.
              Add the rest before you submit.
            </p>
          )}
        </div>
      </Card>

      <Card className="gap-0 rounded-3xl py-0 shadow-none">
        <div className="space-y-5 p-6 sm:p-7">
          <FormSection icon={CreditCard} title="What you will pay" />

          <p className="text-sm text-muted-foreground">
            Nothing is charged now. Payment opens once your date is confirmed.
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
              Something above is still incomplete. Submitting will take you to it.
            </p>
          )}

          <ActionBar>
            <Button variant="ghost" className="rounded-full" onClick={() => onEdit(STEP.TRAVELLERS)} disabled={busy}>
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </Button>
            <Button
              size="lg"
              className="rounded-full sm:min-w-52"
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
          </ActionBar>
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

