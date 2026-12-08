"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useConvex, useMutation, useQuery } from "convex/react";
import { ArrowLeft, Download, FileText, Loader2, Pencil, PlusCircle, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { PortalCredentialsForm } from "@/components/booking/portal-credentials-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { CountrySelect } from "@/components/shared/country-select";
import { Field, FieldGrid } from "@/components/shared/form-field";
import { PageHeader } from "@/components/shared/page-header";
import { PhoneField } from "@/components/shared/phone-field";
import {
  AppointmentStatusBadge,
  ApplicationStatusBadge,
  PaymentStatusBadge,
} from "@/components/shared/status-badge";
import { DetailSkeleton, EmptyState, ErrorState } from "@/components/shared/states";
import { useValidation, zodMessage, type FieldErrors } from "@/hooks/use-validation";
import { emailField, phoneField } from "@/lib/validators/forms";
import {
  formatDate,
  formatPhone,
  fromDateInput,
  maskPassport,
  toDateInput,
} from "@/lib/helpers/format";
import { formatMoney } from "@/lib/helpers/pricing";
import type { ApplicationStatus, PaymentStatusValue } from "@/lib/constants/statuses";
import { friendlyError } from "@/lib/helpers/error-messages";

type Traveller = Doc<"travelers">;

function param(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

/**
 * One customer, from the agency's side: profile, saved travellers, the
 * appointment-portal login, documents, bookings and payments.
 *
 * Every query here resolves the partner from the session server-side; the
 * customer id in the URL is only a lookup key that is checked for ownership.
 */
export default function PartnerCustomerDetailPage() {
  const partnerCustomerId = param(useParams().customerId) as Id<"partnerCustomers">;
  const detail = useQuery(api.partnerBookings.myCustomer, { partnerCustomerId });

  if (detail === undefined) return <DetailSkeleton />;
  if (detail === null) {
    return (
      <ErrorState
        title="Customer not found"
        description="This customer does not exist, or is not on your account."
      />
    );
  }

  const { customer, bookings } = detail;
  const placed = bookings.filter((b) => !b.isDraft);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Customers", href: "/partner/customers" },
          { label: customer.fullName },
        ]}
        title={customer.fullName}
        description={[customer.email, customer.phone ? formatPhone(customer.phone) : null]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/partner/customers">
                <ArrowLeft className="size-4" aria-hidden />
                All customers
              </Link>
            </Button>
            <Button asChild>
              <Link href={`/partner/bookings/new?customer=${customer._id}`}>
                <PlusCircle className="size-4" aria-hidden />
                New booking
              </Link>
            </Button>
          </>
        }
      />

      <Tabs defaultValue="profile" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="travellers">Travellers</TabsTrigger>
          <TabsTrigger value="portal">Appointment portal</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="bookings">Bookings ({placed.length})</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <ProfileCard customer={customer} />
        </TabsContent>

        <TabsContent value="travellers">
          <TravellersCard partnerCustomerId={customer._id} />
        </TabsContent>

        <TabsContent value="portal">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Appointment portal login</CardTitle>
            </CardHeader>
            <CardContent>
              <PortalCredentialsForm
                target={{ kind: "partnerCustomer", partnerCustomerId: customer._id }}
                allowReveal
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="documents">
          <DocumentsCard partnerCustomerId={customer._id} />
        </TabsContent>

        <TabsContent value="bookings">
          <Card>
            <CardContent className="p-0">
              {bookings.length === 0 ? (
                <EmptyState
                  compact
                  icon={Users}
                  title="No bookings yet"
                  description="Nothing has been booked for this customer."
                />
              ) : (
                <ul className="divide-y divide-border">
                  {bookings.map((booking) => (
                    <li key={booking._id} className="flex flex-wrap items-center gap-3 p-4">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs text-muted-foreground">
                          {booking.referenceId}
                        </p>
                        <p className="truncate text-sm">
                          {booking.visaProductName} · {booking.destinationName}
                        </p>
                      </div>
                      {booking.isDraft ? (
                        <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          Draft
                        </span>
                      ) : (
                        <>
                          <ApplicationStatusBadge
                            status={booking.status as ApplicationStatus}
                            size="sm"
                          />
                          {booking.appointment && (
                            <AppointmentStatusBadge
                              status={booking.appointment.status}
                              size="sm"
                            />
                          )}
                        </>
                      )}
                      <div className="shrink-0 text-right text-xs text-muted-foreground">
                        {booking.appointment?.confirmedDate
                          ? `Appointment ${formatDate(booking.appointment.confirmedDate)}`
                          : formatDate(booking.submittedAt ?? booking.createdAt)}
                      </div>
                      <Button asChild size="sm" variant="ghost">
                        <Link
                          href={
                            booking.isDraft
                              ? `/partner/bookings/new?draft=${booking._id}`
                              : `/partner/bookings/${booking._id}`
                          }
                        >
                          Open
                        </Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments">
          <Card>
            <CardContent className="p-0">
              {placed.length === 0 ? (
                <EmptyState
                  compact
                  icon={Users}
                  title="No payments yet"
                  description="Payments appear here once a booking is submitted."
                />
              ) : (
                <ul className="divide-y divide-border">
                  {placed.map((booking) => (
                    <li key={booking._id} className="flex flex-wrap items-center gap-3 p-4">
                      <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                        {booking.referenceId}
                      </p>
                      <PaymentStatusBadge
                        status={booking.paymentStatus as PaymentStatusValue}
                        size="sm"
                      />
                      <span className="text-sm tabular-nums">
                        {formatMoney(booking.total, booking.currency)}
                      </span>
                      {booking.paymentAvailable && (
                        <span className="text-xs text-muted-foreground">Payment open</span>
                      )}
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/partner/bookings/${booking._id}`}>Open</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* --------------------------------- profile -------------------------------- */

function ProfileCard({ customer }: { customer: Doc<"partnerCustomers"> }) {
  const update = useMutation(api.partnerBookings.updateCustomerProfile);
  const [fullName, setFullName] = useState(customer.fullName);
  const [email, setEmail] = useState(customer.email);
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [reference, setReference] = useState(customer.reference ?? "");
  const [notes, setNotes] = useState(customer.notes ?? "");
  const [busy, setBusy] = useState(false);

  const validate = useCallback((): FieldErrors => {
    const errors: FieldErrors = {};
    if (fullName.trim().length < 2) errors["profile-name"] = "Enter the customer's name.";
    const emailError = zodMessage(emailField, email);
    if (emailError) errors["profile-email"] = emailError;
    if (phone.trim()) {
      const phoneError = zodMessage(phoneField, phone);
      if (phoneError) errors["profile-phone"] = phoneError;
    }
    return errors;
  }, [fullName, email, phone]);
  const { errors, check } = useValidation(validate, customer._id);

  async function save() {
    if (!check()) return;
    setBusy(true);
    try {
      const result = await update({
        partnerCustomerId: customer._id,
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      toast.success(
        result.changedFields.length > 0 ? "Customer updated." : "Nothing to change.",
      );
    } catch (error) {
      toast.error(friendlyError(error, "Could not save the customer."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Profile</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <FieldGrid>
          <Field label="Full name" required htmlFor="profile-name" error={errors["profile-name"]}>
            <Input id="profile-name" value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={busy} />
          </Field>
          <Field label="Email" required htmlFor="profile-email" error={errors["profile-email"]}>
            <Input id="profile-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
          </Field>
          <Field label="Phone" htmlFor="profile-phone" error={errors["profile-phone"]}>
            <PhoneField id="profile-phone" value={phone} onChange={setPhone} disabled={busy} />
          </Field>
          <Field label="Your reference" htmlFor="profile-reference" hint="Optional. Your own file number or label.">
            <Input id="profile-reference" value={reference} onChange={(e) => setReference(e.target.value)} disabled={busy} />
          </Field>
          <Field label="Notes" htmlFor="profile-notes" className="sm:col-span-2">
            <Textarea id="profile-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={busy} />
          </Field>
        </FieldGrid>
        <div className="flex justify-end">
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Save changes
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* -------------------------------- travellers ------------------------------ */

function TravellersCard({ partnerCustomerId }: { partnerCustomerId: Id<"partnerCustomers"> }) {
  const travellers = useQuery(api.partnerBookings.listCustomerTravellers, { partnerCustomerId });
  const remove = useMutation(api.partnerBookings.removeCustomerTraveller);
  const [editing, setEditing] = useState<Traveller | "new" | null>(null);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Saved travellers</CardTitle>
        <Button size="sm" onClick={() => setEditing("new")}>
          <PlusCircle className="size-4" aria-hidden />
          Add traveller
        </Button>
      </CardHeader>
      <CardContent>
        {travellers === undefined ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : travellers.length === 0 ? (
          <EmptyState
            compact
            icon={Users}
            title="No saved travellers"
            description="Save their details once and reuse them on every booking."
          />
        ) : (
          <ul className="divide-y divide-border">
            {travellers.map((t) => (
              <li key={t._id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {t.firstName} {t.lastName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      t.nationality,
                      t.passportNumber ? `Passport ${maskPassport(t.passportNumber)}` : null,
                      t.dateOfBirth ? `Born ${formatDate(t.dateOfBirth)}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Edit ${t.firstName}`} onClick={() => setEditing(t)}>
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
                <ConfirmDialog
                  title={`Remove ${t.firstName} ${t.lastName}?`}
                  description="Bookings that already use these details keep them."
                  confirmLabel="Remove"
                  destructive
                  onConfirm={async () => {
                    try {
                      await remove({ partnerCustomerId, travelerId: t._id });
                      toast.success("Traveller removed.");
                    } catch (error) {
                      toast.error(friendlyError(error, "Could not remove the traveller."));
                    }
                  }}
                  trigger={
                    <Button variant="ghost" size="icon" aria-label={`Remove ${t.firstName}`}>
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <TravellerDialog
        partnerCustomerId={partnerCustomerId}
        traveller={editing}
        onOpenChange={(open) => !open && setEditing(null)}
      />
    </Card>
  );
}

const GENDER_OPTIONS = [
  ["", "Not stated"],
  ["male", "Male"],
  ["female", "Female"],
  ["other", "Other"],
  ["prefer_not_to_say", "Prefer not to say"],
] as const;

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand";

function TravellerDialog({
  partnerCustomerId,
  traveller,
  onOpenChange,
}: {
  partnerCustomerId: Id<"partnerCustomers">;
  traveller: Traveller | "new" | null;
  onOpenChange: (open: boolean) => void;
}) {
  const upsert = useMutation(api.partnerBookings.upsertCustomerTraveller);
  const existing = traveller === "new" ? null : traveller;
  const key = traveller === null ? null : traveller === "new" ? "new" : traveller._id;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (key !== loadedKey) {
    setLoadedKey(key);
    setF({
      firstName: existing?.firstName ?? "",
      middleName: existing?.middleName ?? "",
      lastName: existing?.lastName ?? "",
      dateOfBirth: toDateInput(existing?.dateOfBirth),
      gender: existing?.gender ?? "",
      nationality: existing?.nationality ?? "",
      maritalStatus: existing?.maritalStatus ?? "",
      occupation: existing?.occupation ?? "",
      email: existing?.email ?? "",
      phone: existing?.phone ?? "",
      line1: existing?.address?.line1 ?? "",
      line2: existing?.address?.line2 ?? "",
      city: existing?.address?.city ?? "",
      state: existing?.address?.state ?? "",
      postalCode: existing?.address?.postalCode ?? "",
      country: existing?.address?.country ?? "India",
      passportNumber: existing?.passportNumber ?? "",
      passportIssueDate: toDateInput(existing?.passportIssueDate),
      passportExpiryDate: toDateInput(existing?.passportExpiryDate),
      passportIssuingCountry: existing?.passportIssuingCountry ?? "",
      passportIssuingAuthority: existing?.passportIssuingAuthority ?? "",
    });
  }

  const set = (name: string) => (value: string) => setF((cur) => ({ ...cur, [name]: value }));
  const text = (name: string) => ({
    id: `trav-${name}`,
    value: f[name] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(name)(e.target.value),
    disabled: busy,
  });

  const validate = useCallback((): FieldErrors => {
    const errors: FieldErrors = {};
    if (!(f.firstName ?? "").trim()) errors["trav-firstName"] = "Enter the first name.";
    if (!(f.lastName ?? "").trim()) errors["trav-lastName"] = "Enter the last name.";
    const passport = (f.passportNumber ?? "").trim();
    if (passport && !/^[A-Za-z0-9]{5,15}$/.test(passport)) {
      errors["trav-passportNumber"] = "Use 5 to 15 letters and numbers, with no spaces.";
    }
    const issue = fromDateInput(f.passportIssueDate ?? "");
    const expiry = fromDateInput(f.passportExpiryDate ?? "");
    if (issue && expiry && expiry <= issue) {
      errors["trav-passportExpiryDate"] = "Expiry must be after the issue date.";
    }
    const dob = fromDateInput(f.dateOfBirth ?? "");
    if (dob && dob > Date.now()) errors["trav-dateOfBirth"] = "Date of birth cannot be in the future.";
    return errors;
  }, [f]);
  const { errors, check } = useValidation(validate, key ?? "closed");

  async function save() {
    if (!check()) return;
    const opt = (name: string) => (f[name] ?? "").trim() || undefined;
    const hasAddress = opt("line1") && opt("city") && opt("country");
    setBusy(true);
    try {
      await upsert({
        partnerCustomerId,
        travelerId: existing?._id,
        firstName: f.firstName.trim(),
        middleName: opt("middleName"),
        lastName: f.lastName.trim(),
        dateOfBirth: fromDateInput(f.dateOfBirth ?? ""),
        gender: opt("gender"),
        nationality: opt("nationality"),
        maritalStatus: opt("maritalStatus"),
        occupation: opt("occupation"),
        email: opt("email"),
        phone: opt("phone"),
        address: hasAddress
          ? {
              line1: f.line1.trim(),
              line2: opt("line2"),
              city: f.city.trim(),
              state: opt("state"),
              postalCode: opt("postalCode"),
              country: f.country.trim(),
            }
          : undefined,
        passportNumber: opt("passportNumber"),
        passportIssueDate: fromDateInput(f.passportIssueDate ?? ""),
        passportExpiryDate: fromDateInput(f.passportExpiryDate ?? ""),
        passportIssuingCountry: opt("passportIssuingCountry"),
        passportIssuingAuthority: opt("passportIssuingAuthority"),
      });
      toast.success(existing ? "Traveller updated." : "Traveller saved.");
      onOpenChange(false);
    } catch (error) {
      toast.error(friendlyError(error, "Could not save the traveller."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={traveller !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit traveller" : "Add a traveller"}</DialogTitle>
          <DialogDescription>
            Saved once, then reused on every booking for this customer.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <FieldGrid>
            <Field label="First name" required htmlFor="trav-firstName" error={errors["trav-firstName"]}>
              <Input {...text("firstName")} />
            </Field>
            <Field label="Middle name" htmlFor="trav-middleName">
              <Input {...text("middleName")} />
            </Field>
            <Field label="Last name" required htmlFor="trav-lastName" error={errors["trav-lastName"]}>
              <Input {...text("lastName")} />
            </Field>
            <Field label="Date of birth" htmlFor="trav-dateOfBirth" error={errors["trav-dateOfBirth"]}>
              <Input type="date" {...text("dateOfBirth")} />
            </Field>
            <Field label="Gender" htmlFor="trav-gender">
              <select id="trav-gender" className={selectClass} value={f.gender ?? ""} onChange={(e) => set("gender")(e.target.value)} disabled={busy}>
                {GENDER_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
            <Field label="Nationality" htmlFor="trav-nationality">
              <CountrySelect id="trav-nationality" value={f.nationality} onChange={set("nationality")} disabled={busy} />
            </Field>
            <Field label="Marital status" htmlFor="trav-maritalStatus">
              <Input {...text("maritalStatus")} />
            </Field>
            <Field label="Occupation" htmlFor="trav-occupation">
              <Input {...text("occupation")} />
            </Field>
            <Field label="Email" htmlFor="trav-email">
              <Input type="email" {...text("email")} />
            </Field>
            <Field label="Phone" htmlFor="trav-phone">
              <Input {...text("phone")} />
            </Field>
            <Field label="Address" htmlFor="trav-line1" className="sm:col-span-2">
              <Input {...text("line1")} placeholder="Address line 1" />
            </Field>
            <Field label="Address line 2" htmlFor="trav-line2" className="sm:col-span-2">
              <Input {...text("line2")} />
            </Field>
            <Field label="City" htmlFor="trav-city">
              <Input {...text("city")} />
            </Field>
            <Field label="State" htmlFor="trav-state">
              <Input {...text("state")} />
            </Field>
            <Field label="Postal code" htmlFor="trav-postalCode">
              <Input {...text("postalCode")} />
            </Field>
            <Field label="Country" htmlFor="trav-country">
              <CountrySelect id="trav-country" value={f.country} onChange={set("country")} disabled={busy} />
            </Field>
            <Field label="Passport number" htmlFor="trav-passportNumber" error={errors["trav-passportNumber"]}>
              <Input {...text("passportNumber")} className="font-mono uppercase" />
            </Field>
            <Field label="Issuing country" htmlFor="trav-passportIssuingCountry">
              <CountrySelect id="trav-passportIssuingCountry" value={f.passportIssuingCountry} onChange={set("passportIssuingCountry")} disabled={busy} />
            </Field>
            <Field label="Issue date" htmlFor="trav-passportIssueDate">
              <Input type="date" {...text("passportIssueDate")} />
            </Field>
            <Field label="Expiry date" htmlFor="trav-passportExpiryDate" error={errors["trav-passportExpiryDate"]}>
              <Input type="date" {...text("passportExpiryDate")} />
            </Field>
            <Field label="Issuing authority" htmlFor="trav-passportIssuingAuthority" className="sm:col-span-2">
              <Input {...text("passportIssuingAuthority")} />
            </Field>
          </FieldGrid>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {existing ? "Save changes" : "Save traveller"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------- documents ------------------------------- */

function DocumentsCard({ partnerCustomerId }: { partnerCustomerId: Id<"partnerCustomers"> }) {
  const convex = useConvex();
  const documents = useQuery(api.partnerBookings.listCustomerDocuments, { partnerCustomerId });
  const [opening, setOpening] = useState<string | null>(null);

  async function open(documentId: Id<"documents">) {
    setOpening(documentId);
    try {
      const url = await convex.query(api.documents.getSignedUrl, { documentId });
      if (!url) {
        toast.error("That file could not be opened.");
        return;
      }
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(friendlyError(error, "Could not open the file."));
    } finally {
      setOpening(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Documents on their bookings</CardTitle>
      </CardHeader>
      <CardContent>
        {documents === undefined ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : documents.length === 0 ? (
          <EmptyState
            compact
            icon={FileText}
            title="No documents yet"
            description="Upload or replace documents from the booking page."
          />
        ) : (
          <ul className="divide-y divide-border">
            {documents.map((d) => (
              <li key={d._id} className="flex flex-wrap items-center gap-3 py-3">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{d.label}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {d.referenceId} · {d.fileName} · {formatDate(d.createdAt)}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => open(d._id)} disabled={opening === d._id}>
                  {opening === d._id ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Download className="size-3.5" aria-hidden />
                  )}
                  Open
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/partner/bookings/${d.applicationId}`}>Replace</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
