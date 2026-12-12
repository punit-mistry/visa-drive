"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  Info,
  Loader2,
  Minus,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { AppointmentPreferencesForm } from "@/components/booking/appointment-preferences-form";
import { Stepper } from "@/components/booking/stepper";
import { ActionBar } from "@/components/booking/action-bar";
import { PortalCredentialsForm } from "@/components/booking/portal-credentials-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { FieldError } from "@/components/shared/form-field";
import { IncompleteChecklist } from "@/components/shared/incomplete-checklist";
import { PageHeader } from "@/components/shared/page-header";
import { DemoContentBadge } from "@/components/shared/status-badge";
import { EmptyState, ListSkeleton } from "@/components/shared/states";
import { useDebounce } from "@/hooks/use-debounce";
import { useValidation, type FieldErrors } from "@/hooks/use-validation";
import { formatDate } from "@/lib/helpers/format";
import { formatMoney } from "@/lib/helpers/pricing";
import { formatMarginPercent } from "@/lib/helpers/partner-pricing";
import {
  friendlyError,
  incompleteApplicationSummary,
  parseIncompleteApplication,
  pruneIncomplete,
  type IncompleteApplication,
} from "@/lib/helpers/error-messages";

/* ============================================================================
 * The partner booking wizard.
 *
 * Three steps, one draft application behind them:
 *   1. the customer's appointment-portal login,
 *   2. preferred / unavailable appointment dates (+ previous refusal),
 *   3. review and submit — no payment now; it opens once VisaDrive confirms
 *      an appointment date.
 *
 * Who the booking is for and which service are *context*, not steps: they sit
 * in the header bar above the stepper. The wizard never asks for customer
 * details, travellers, passports or documents — those live on the Customers
 * pages, and `applications.submit` builds the applicants from the customer's
 * saved travellers.
 *
 * Pricing is displayed, never submitted. Every figure on screen came from
 * `partnerPricing.myProduct`, and `partnerBookings.createDraft` recomputes it
 * server-side before writing anything.
 * ========================================================================== */

const STEP_CREDENTIALS = 1;
const STEP_DATES = 2;
const STEP_REVIEW = 3;

const STEPS = [
  { id: STEP_CREDENTIALS, label: "Login" },
  { id: STEP_DATES, label: "Dates" },
  { id: STEP_REVIEW, label: "Review" },
];

type DraftPayload =
  | {
      application: Doc<"applications">;
      applicants: Doc<"applicants">[];
      documents: Doc<"documents">[];
      product: Doc<"visaProducts"> | null;
      requirements: Doc<"visaRequirements">[];
      destination: Doc<"destinations"> | null;
    }
  | undefined;

export default function PartnerNewBookingPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={6} />}>
      <NewBookingWizard />
    </Suspense>
  );
}

function NewBookingWizard() {
  const router = useRouter();
  const params = useSearchParams();

  const draftParam = params.get("draft");
  const productParam = params.get("product");
  const customerParam = params.get("customer");

  // null means "follow the data": the first incomplete step once the draft and
  // login status have loaded — so a resumed draft, or a customer whose portal login is
  // already saved, never lands on a screen that has nothing left to ask.
  const [step, setStep] = useState<number | null>(null);
  const [editingLogin, setEditingLogin] = useState(false);
  const [visaProductId, setVisaProductId] = useState<Id<"visaProducts"> | null>(
    productParam ? (productParam as Id<"visaProducts">) : null,
  );
  const [manualCount, setManualCount] = useState<number | null>(null);
  const [partnerCustomerId, setPartnerCustomerId] =
    useState<Id<"partnerCustomers"> | null>(
      customerParam ? (customerParam as Id<"partnerCustomers">) : null,
    );
  const [applicationId, setApplicationId] = useState<Id<"applications"> | null>(
    draftParam ? (draftParam as Id<"applications">) : null,
  );
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [incomplete, setIncomplete] = useState<IncompleteApplication | null>(null);
  const [datesDirty, setDatesDirty] = useState(false);

  const createDraft = useMutation(api.partnerBookings.createDraft);
  const submit = useMutation(api.applications.submit);
  const discardDraft = useMutation(api.partnerBookings.discardDraft);
  const setPreferences = useMutation(api.appointments.setAppointmentPreferences);

  // Once a draft exists it is the source of truth for product, travellers and
  // customer — so a reload, or a partner coming back tomorrow, resumes
  // exactly where they were.
  const draft = useQuery(
    api.applications.getDraft,
    applicationId ? { applicationId } : "skip",
  );
  const draftApplication = draft?.application ?? null;

  const savedTravellers = useQuery(
    api.partnerBookings.listCustomerTravellers,
    partnerCustomerId && !applicationId ? { partnerCustomerId } : "skip",
  );

  const effectiveProductId = draftApplication?.visaProductId ?? visaProductId;
  const travellerCount =
    draftApplication?.travellerCount ??
    manualCount ??
    Math.max(1, savedTravellers?.length ?? 1);

  const credentials = useQuery(
    api.appointmentCredentials.getSummary,
    applicationId ? { target: { kind: "application", applicationId } } : "skip",
  );

  const quote = useQuery(
    api.partnerPricing.myProduct,
    effectiveProductId ? { visaProductId: effectiveProductId, travellerCount } : "skip",
  );

  const loginSaved = credentials?.exists === true;
  const datesChosen = (draftApplication?.appointment?.preferredDates.length ?? 0) > 0;
  const autoStep =
    applicationId && draft !== undefined && credentials !== undefined
      ? !loginSaved
        ? STEP_CREDENTIALS
        : !datesChosen
          ? STEP_DATES
          : STEP_REVIEW
      : undefined;
  const currentStep = step ?? autoStep ?? STEP_CREDENTIALS;
  const stepReady = step !== null || autoStep !== undefined;

  // The refused-submit checklist, minus whatever has been fixed since.
  const preferredCount = draftApplication?.appointment?.preferredDates.length ?? 0;
  const liveIncomplete = useMemo(() => {
    if (!incomplete) return null;
    return pruneIncomplete(incomplete, {
      travellers: [],
      uploaded: [],
      termsAccepted,
      travellerCount,
      hasPreferredDates: preferredCount > 0,
      hasCredentials: credentials?.exists === true,
    });
  }, [incomplete, termsAccepted, travellerCount, preferredCount, credentials]);

  // Validated when Submit is clicked, then live: the button is never disabled
  // for a reason the user cannot see.
  const validateStep = useCallback((): FieldErrors => {
    const errors: FieldErrors = {};
    if (currentStep === STEP_REVIEW && !termsAccepted) {
      errors["partner-terms"] =
        "Confirm the customer's details are correct and the customer agreed to the terms.";
    }
    return errors;
  }, [currentStep, termsAccepted]);
  const { errors, check } = useValidation(validateStep, currentStep);

  async function startBooking() {
    if (applicationId || !visaProductId || !partnerCustomerId) return;
    setCreating(true);
    try {
      const result = await createDraft({
        visaProductId,
        travellerCount,
        partnerCustomerId,
      });
      setApplicationId(result.applicationId);
      setPartnerCustomerId(result.partnerCustomerId);
      setStep(null);
      toast.success(
        result.reused
          ? `Resuming ${result.referenceId}.`
          : `Booking ${result.referenceId} started.`,
        {
          description: `${formatMoney(result.partnerPrice, result.currency)} · your margin ${formatMoney(
            result.marginAmount,
            result.currency,
          )}.`,
        },
      );
    } catch (error) {
      toast.error(friendlyError(error, "Could not start the booking."));
    } finally {
      setCreating(false);
    }
  }

  async function discard() {
    if (!applicationId) return;
    if (!window.confirm("Discard this draft booking so you can change the customer or service?")) {
      return;
    }
    try {
      await discardDraft({ applicationId });
      toast.success("Draft discarded.");
      setApplicationId(null);
      setManualCount(null);
      setIncomplete(null);
      setTermsAccepted(false);
      setStep(null);
      router.replace(
        customerParam
          ? `/partner/bookings/new?customer=${customerParam}`
          : "/partner/bookings/new",
      );
    } catch (error) {
      toast.error(friendlyError(error, "Could not discard the draft."));
    }
  }

  function goNext() {
    if (currentStep === STEP_CREDENTIALS && !credentials?.exists) {
      toast.error("Save the customer's appointment portal login to continue.");
      return;
    }
    setEditingLogin(false);
    setStep(Math.min(currentStep + 1, STEPS.length));
  }

  async function handleSubmit() {
    if (!applicationId) return;
    if (!check()) return;

    setSubmitting(true);
    setIncomplete(null);
    try {
      const result = await submit({ applicationId, acceptTerms: true });
      toast.success(`Appointment booking ${result.referenceId} submitted.`, {
        description: "VisaDrive will confirm the appointment date; payment opens after that.",
      });
      router.push(`/partner/bookings/${result.applicationId}`);
    } catch (error) {
      const details = parseIncompleteApplication(error);
      if (details) {
        setIncomplete(details);
        toast.error(incompleteApplicationSummary(details));
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        toast.error(friendlyError(error, "Could not submit the booking."));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Bookings", href: "/partner/bookings" },
          { label: "New booking" },
        ]}
        title="Book an appointment"
        description="Pick the customer and visa, then the dates you want."
      />

      <BookingContextBar
        applicationId={applicationId}
        draftApplication={draftApplication}
        partnerCustomerId={partnerCustomerId}
        onCustomer={setPartnerCustomerId}
        visaProductId={effectiveProductId}
        onProduct={setVisaProductId}
        travellerCount={travellerCount}
        onTravellerCount={setManualCount}
        creating={creating}
        onStart={startBooking}
        onDiscard={discard}
      />

      {applicationId ? (
        <>
          <div className="rounded-2xl border border-border bg-card px-5 py-4">
            <Stepper
              steps={STEPS}
              current={currentStep}
              completed={(id) => [loginSaved, datesChosen, false][id - 1] ?? false}
              canSelect={() => true}
              onSelect={setStep}
            />
          </div>

          {liveIncomplete && (
            <IncompleteChecklist
              info={liveIncomplete}
              onFixDates={() => {
                setStep(STEP_DATES);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              onFixCredentials={() => {
                setStep(STEP_CREDENTIALS);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              {currentStep === STEP_CREDENTIALS && stepReady && (
                <Card className="rounded-3xl shadow-none">
                  <CardContent className="space-y-6 p-6 sm:p-8">
                    <div>
                      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                        Appointment portal login
                      </h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        We book on the official site using the customer&apos;s login.
                      </p>
                    </div>
                    {loginSaved && !editingLogin ? (
                      <SavedLoginLine
                        hint={credentials?.loginIdHint ?? null}
                        onEdit={() => setEditingLogin(true)}
                      />
                    ) : (
                      <PortalCredentialsForm
                        target={{ kind: "application", applicationId }}
                      />
                    )}
                  </CardContent>
                </Card>
              )}

              {currentStep === STEP_DATES && (
                <Card className="rounded-3xl shadow-none">
                  <CardContent className="space-y-6 p-6 sm:p-8">
                    <div>
                      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                        Pick appointment dates
                      </h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Choose the days that suit the customer. We confirm one.
                      </p>
                    </div>
                    {loginSaved && (
                      <SavedLoginLine
                        hint={credentials?.loginIdHint ?? null}
                        onEdit={() => {
                          setEditingLogin(true);
                          setStep(STEP_CREDENTIALS);
                        }}
                      />
                    )}
                    <AppointmentPreferencesForm
                      initial={{
                        preferredDates: draftApplication?.appointment?.preferredDates ?? [],
                        unavailableDates: draftApplication?.appointment?.unavailableDates ?? [],
                        hasPreviousVisaRejection: draftApplication?.hasPreviousVisaRejection,
                        previousVisaRejectionNote: draftApplication?.previousVisaRejectionNote,
                      }}
                      saveLabel="Save and continue"
                      pinnedActions
                      onSave={(values) => setPreferences({ applicationId, ...values })}
                      onSaved={() => {
                        setDatesDirty(false);
                        setStep(STEP_REVIEW);
                      }}
                      onDirtyChange={setDatesDirty}
                      secondaryAction={
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setEditingLogin(false);
                            setStep(STEP_CREDENTIALS);
                          }}
                        >
                          <ArrowLeft className="size-4" aria-hidden />
                          Back
                        </Button>
                      }
                    />
                    {datesDirty && (
                      <p className="text-xs text-muted-foreground">
                        You have unsaved date changes.
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}

              {currentStep === STEP_REVIEW && (
                <ReviewStep
                  draft={draft}
                  credentials={credentials}
                  termsAccepted={termsAccepted}
                  onTermsAccepted={setTermsAccepted}
                  error={errors["partner-terms"]}
                />
              )}

              {stepReady && currentStep !== STEP_DATES && (
                <ActionBar className="sm:border-t-0 sm:pt-0">
                  <Button
                    variant="outline"
                    className="rounded-full"
                    onClick={() => setStep(Math.max(STEP_CREDENTIALS, currentStep - 1))}
                    disabled={currentStep === STEP_CREDENTIALS || submitting}
                  >
                    <ArrowLeft className="size-4" aria-hidden />
                    Back
                  </Button>

                  {currentStep < STEP_REVIEW ? (
                    <Button
                      className="rounded-full"
                      onClick={goNext}
                      disabled={currentStep === STEP_CREDENTIALS && !credentials?.exists}
                    >
                      Continue
                      <ArrowRight className="size-4" aria-hidden />
                    </Button>
                  ) : (
                    <Button className="rounded-full" onClick={handleSubmit} disabled={submitting}>
                      {submitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
                      {submitting ? "Booking…" : "Book appointment"}
                      {!submitting && <Check className="size-4" aria-hidden />}
                    </Button>
                  )}
                </ActionBar>
              )}
            </div>

            <div className="lg:sticky lg:top-24 lg:self-start">
              <QuoteSummary quote={quote} travellerCount={travellerCount} />
            </div>
          </div>
        </>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <EmptyState
              icon={FileText}
              title="Choose who and what to book"
              description="Pick a customer and a visa service above, then continue."
            />
          </div>
          <div className="lg:sticky lg:top-24 lg:self-start">
            <QuoteSummary quote={quote} travellerCount={travellerCount} />
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                               booking context                              */
/* -------------------------------------------------------------------------- */

/**
 * "Booking for <customer> · <service> · <n> traveller(s)". Before a draft
 * exists these are editable; once it does they are locked and the only way to
 * change them is to discard the draft.
 */
function BookingContextBar({
  applicationId,
  draftApplication,
  partnerCustomerId,
  onCustomer,
  visaProductId,
  onProduct,
  travellerCount,
  onTravellerCount,
  creating,
  onStart,
  onDiscard,
}: {
  applicationId: Id<"applications"> | null;
  draftApplication: Doc<"applications"> | null;
  partnerCustomerId: Id<"partnerCustomers"> | null;
  onCustomer: (id: Id<"partnerCustomers"> | null) => void;
  visaProductId: Id<"visaProducts"> | null;
  onProduct: (id: Id<"visaProducts"> | null) => void;
  travellerCount: number;
  onTravellerCount: (count: number) => void;
  creating: boolean;
  onStart: () => void;
  onDiscard: () => void;
}) {
  const [search, setSearch] = useState("");
  const [serviceSearch, setServiceSearch] = useState("");
  const debouncedSearch = useDebounce(search);
  const locked = !!applicationId;

  const customers = useQuery(
    api.partnerBookings.listMyCustomers,
    locked || partnerCustomerId
      ? "skip"
      : {
          paginationOpts: { numItems: 50, cursor: null },
          search: debouncedSearch.trim() || undefined,
        },
  );
  const chosenCustomer = useQuery(
    api.partnerBookings.myCustomer,
    partnerCustomerId && !locked ? { partnerCustomerId } : "skip",
  );
  const catalogue = useQuery(
    api.partnerPricing.myCatalogue,
    locked ? "skip" : {},
  );

  const serviceRows = useMemo(() => {
    const needle = serviceSearch.trim().toLowerCase();
    const rows = catalogue?.rows ?? [];
    if (!needle) return rows;
    return rows.filter((r) =>
      `${r.destinationName} ${r.productName}`.toLowerCase().includes(needle),
    );
  }, [catalogue, serviceSearch]);

  const customerName = locked
    ? (draftApplication?.customerName ?? "…")
    : (chosenCustomer?.customer.fullName ?? null);
  const serviceName = locked
    ? draftApplication?.visaProductName
    : catalogue?.rows.find((r) => r.visaProductId === visaProductId)?.productName;

  const canStart = !locked && !!partnerCustomerId && !!visaProductId;

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            <span className="text-muted-foreground">Booking for </span>
            <span className="font-medium">{customerName ?? "choose a customer"}</span>
            <span className="text-muted-foreground"> · </span>
            <span className="font-medium">{serviceName ?? "choose a service"}</span>
            <span className="text-muted-foreground"> · </span>
            <span className="font-medium tabular-nums">
              {travellerCount} traveller{travellerCount === 1 ? "" : "s"}
            </span>
          </p>
          {locked && draftApplication?.isDraft && (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive"
              onClick={onDiscard}
            >
              <Trash2 className="size-3.5" aria-hidden />
              Discard draft
            </Button>
          )}
        </div>

        {locked ? (
          <p className="text-xs text-muted-foreground">
            The customer and service are fixed once a booking is started. Discard
            the draft to change them.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto_auto] md:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="booking-customer" className="text-xs">
                Customer
              </Label>
              {partnerCustomerId ? (
                <SelectedChip
                  label={chosenCustomer?.customer.fullName ?? "…"}
                  onChange={() => onCustomer(null)}
                />
              ) : (
                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search your customers"
                      className="pl-9"
                      aria-label="Search your customers"
                    />
                  </div>
                  <select
                    id="booking-customer"
                    value=""
                    onChange={(e) =>
                      e.target.value &&
                      onCustomer(e.target.value as Id<"partnerCustomers">)
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand"
                  >
                    <option value="">
                      {customers === undefined
                        ? "Loading customers…"
                        : customers.page.length === 0
                          ? "No customers found"
                          : "Select a customer"}
                    </option>
                    {(customers?.page ?? []).map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.fullName} · {c.email}
                      </option>
                    ))}
                  </select>
                  <QuickAddCustomer onCreated={onCustomer} />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="booking-service" className="text-xs">
                Visa service
              </Label>
              {visaProductId ? (
                <SelectedChip
                  label={serviceName ?? "…"}
                  onChange={() => onProduct(null)}
                />
              ) : (
                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                    <Input
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      placeholder="Search visa services"
                      className="pl-9"
                      aria-label="Search visa services"
                    />
                  </div>
                  <select
                    id="booking-service"
                    value=""
                    onChange={(e) =>
                      e.target.value &&
                      onProduct(e.target.value as Id<"visaProducts">)
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand"
                  >
                    <option value="">
                      {catalogue === undefined
                        ? "Loading services…"
                        : serviceRows.length === 0
                          ? "No services found"
                          : "Select a service"}
                    </option>
                    {serviceRows.map((row) => (
                      <option key={row.visaProductId} value={row.visaProductId}>
                        {row.destinationName} · {row.productName} ·{" "}
                        {formatMoney(row.partnerPrice, row.currency)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Travellers</Label>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  aria-label="Fewer travellers"
                  disabled={travellerCount <= 1}
                  onClick={() => onTravellerCount(Math.max(1, travellerCount - 1))}
                >
                  <Minus className="size-4" aria-hidden />
                </Button>
                <span className="w-8 text-center text-sm font-medium tabular-nums">
                  {travellerCount}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  aria-label="More travellers"
                  disabled={travellerCount >= 20}
                  onClick={() => onTravellerCount(Math.min(20, travellerCount + 1))}
                >
                  <Plus className="size-4" aria-hidden />
                </Button>
              </div>
            </div>

            <Button onClick={onStart} disabled={!canStart || creating}>
              {creating && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Continue
              {!creating && <ArrowRight className="size-4" aria-hidden />}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SelectedChip({
  label,
  onChange,
}: {
  label: string;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate rounded-md border border-input bg-surface px-3 py-2 text-sm font-medium">
        {label}
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onChange}>
        Change
      </Button>
    </div>
  );
}

/** Add a customer without leaving the booking: name + email, nothing else. */
function QuickAddCustomer({
  onCreated,
}: {
  onCreated: (id: Id<"partnerCustomers">) => void;
}) {
  const upsert = useMutation(api.partnerBookings.upsertCustomer);
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const result = await upsert({ fullName, email });
      toast.success("Customer added.");
      onCreated(result.partnerCustomerId);
    } catch (error) {
      toast.error(friendlyError(error, "Could not add the customer."));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 text-xs"
        onClick={() => setOpen(true)}
      >
        <UserPlus className="size-3.5" aria-hidden />
        Add new customer
      </Button>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-3">
      <Input
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
        placeholder="Customer full name"
        aria-label="New customer full name"
      />
      <Input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Customer email"
        aria-label="New customer email"
      />
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          onClick={save}
          disabled={saving || fullName.trim().length < 2 || !email.includes("@")}
        >
          {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
          Add customer
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function SavedLoginLine({
  hint,
  onEdit,
}: {
  hint: string | null;
  onEdit: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <span className="flex items-center gap-2">
        <Check className="size-4 text-success" aria-hidden />
        <span className="font-medium">Portal login saved</span>
        {hint && <span className="font-mono text-muted-foreground">{hint}</span>}
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
        Edit
      </Button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                         step 3: payment after appointment                  */
/* -------------------------------------------------------------------------- */

function ReviewStep({
  draft,
  credentials,
  termsAccepted,
  onTermsAccepted,
  error,
}: {
  draft: DraftPayload;
  credentials: { exists: boolean; loginIdHint: string | null } | undefined;
  termsAccepted: boolean;
  onTermsAccepted: (value: boolean) => void;
  error?: string;
}) {
  if (!draft) return <ListSkeleton rows={4} />;

  const { application } = draft;
  const margin = application.partnerMargin;

  return (
    <div className="space-y-4">
      <Card className="rounded-3xl shadow-none">
        <CardContent className="space-y-6 p-6 sm:p-8">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Review and book
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Check the details, then send them to VisaDrive.
            </p>
          </div>

          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <ReviewRow label="Customer">{application.customerName}</ReviewRow>
            <ReviewRow label="Service">
              {application.visaProductName}
              <span className="text-muted-foreground">
                {" "}
                · {application.destinationName}
              </span>
            </ReviewRow>
            <ReviewRow label="Travellers">{application.travellerCount}</ReviewRow>
            <ReviewRow label="Appointment portal login">
              {credentials?.exists ? (
                <span className="font-mono">{credentials.loginIdHint ?? "Saved"}</span>
              ) : (
                <span className="text-destructive">Not saved yet</span>
              )}
            </ReviewRow>
            <ReviewRow label="Preferred dates">
              {(application.appointment?.preferredDates ?? []).length === 0 ? (
                <span className="text-destructive">None chosen yet</span>
              ) : (
                (application.appointment?.preferredDates ?? [])
                  .map((d) => formatDate(d))
                  .join(", ")
              )}
            </ReviewRow>
            <ReviewRow label="Unavailable dates">
              {(application.appointment?.unavailableDates ?? []).length === 0
                ? "None"
                : (application.appointment?.unavailableDates ?? [])
                    .map((d) => formatDate(d))
                    .join(", ")}
            </ReviewRow>
            <ReviewRow label="Previous visa refusal">
              {application.hasPreviousVisaRejection === undefined
                ? "Not answered"
                : application.hasPreviousVisaRejection
                  ? "Yes"
                  : "No"}
            </ReviewRow>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-4 p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            What this booking is worth
          </p>
          <dl className="space-y-2.5 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">VisaDrive base price</dt>
              <dd className="tabular-nums">
                {formatMoney(
                  margin?.basePrice ?? application.pricing.total,
                  application.pricing.currency,
                )}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Your customer pays</dt>
              <dd className="font-semibold tabular-nums">
                {formatMoney(
                  application.pricing.total,
                  application.pricing.currency,
                )}
              </dd>
            </div>
            {margin && margin.marginAmount > 0 && (
              <div className="flex items-baseline justify-between gap-4 border-t border-border pt-2.5">
                <dt className="text-muted-foreground">Your margin</dt>
                <dd className="font-semibold tabular-nums text-success">
                  {formatMoney(margin.marginAmount, margin.currency)}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {formatMarginPercent(margin.marginPercent)}
                  </span>
                </dd>
              </div>
            )}
          </dl>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Recomputed by VisaDrive when you submit, from the live catalogue and
            your agreed rate.
          </p>
        </CardContent>
      </Card>

      <div className="flex items-start gap-3 rounded-xl border border-border bg-surface p-4">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="text-sm">
          <p className="font-medium">No payment now</p>
          <p className="mt-0.5 text-muted-foreground">
            VisaDrive will confirm the appointment date; payment opens after
            confirmation.
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="p-5">
          <div className="flex items-start gap-3">
            <Checkbox
              id="partner-terms"
              checked={termsAccepted}
              onCheckedChange={(checked) => onTermsAccepted(checked === true)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "partner-terms-error" : undefined}
              className="mt-0.5"
            />
            <Label
              htmlFor="partner-terms"
              className="text-sm font-normal leading-relaxed text-muted-foreground"
            >
              I confirm the customer&apos;s details are correct and the customer
              agreed to VisaDrive&apos;s{" "}
              <Link
                href="/terms"
                target="_blank"
                className="rounded-sm font-medium text-brand transition-colors hover:text-brand-deep focus-brand"
              >
                terms
              </Link>{" "}
              and{" "}
              <Link
                href="/refund-policy"
                target="_blank"
                className="rounded-sm font-medium text-brand transition-colors hover:text-brand-deep focus-brand"
              >
                refund policy
              </Link>
              .
            </Label>
          </div>
          <div className="mt-2">
            <FieldError id="partner-terms" message={error} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ReviewRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 text-sm">{children}</dd>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                   summary                                  */
/* -------------------------------------------------------------------------- */

function QuoteSummary({
  quote,
  travellerCount,
}: {
  quote: ReturnType<typeof useQuery<typeof api.partnerPricing.myProduct>>;
  travellerCount: number;
}) {
  if (quote === undefined) {
    return (
      <Card>
        <CardContent className="p-5">
          <ListSkeleton rows={1} />
        </CardContent>
      </Card>
    );
  }

  if (!quote) {
    return (
      <Card>
        <CardContent className="p-5">
          <p className="text-sm text-muted-foreground">
            Pick a visa service to see your price.
          </p>
        </CardContent>
      </Card>
    );
  }

  const { product, destination, quote: pricing } = quote;

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Your quote
          </p>
          <p className="mt-1.5 text-sm font-medium">{product.name}</p>
          <p className="text-xs text-muted-foreground">
            {destination?.name}
            {product.isDemoContent && (
              <>
                {" "}
                <DemoContentBadge />
              </>
            )}
          </p>
        </div>

        <Separator />

        <dl className="space-y-2.5 text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Travellers</dt>
            <dd className="tabular-nums">{travellerCount}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">Base price</dt>
            <dd className="tabular-nums">
              {formatMoney(pricing.basePrice, pricing.currency)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="font-medium">Customer pays</dt>
            <dd className="text-base font-semibold tabular-nums">
              {formatMoney(pricing.partnerPrice, pricing.currency)}
            </dd>
          </div>
          {pricing.marginAmount > 0 && (
            <div className="flex items-baseline justify-between gap-4 border-t border-border pt-2.5">
              <dt className="text-muted-foreground">Your margin</dt>
              <dd className="font-semibold tabular-nums text-success">
                {formatMoney(pricing.marginAmount, pricing.currency)}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {formatMarginPercent(pricing.marginPercent)}
                </span>
              </dd>
            </div>
          )}
        </dl>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {pricing.source === "product"
            ? "A rate agreed specifically for this service."
            : pricing.source === "default"
              ? "Your account's standard markup."
              : "VisaDrive's base price — no markup is configured for this service."}
        </p>
      </CardContent>
    </Card>
  );
}
