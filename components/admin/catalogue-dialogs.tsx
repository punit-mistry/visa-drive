"use client";

import { useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Field, FieldGrid } from "@/components/shared/form-field";
import { friendlyError } from "@/lib/helpers/error-messages";
import { titleCase } from "@/lib/helpers/format";
import { parseMoney } from "@/lib/helpers/pricing";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs focus-brand";

export const VISA_CATEGORIES = [
  "tourist",
  "business",
  "student",
  "transit",
  "medical",
  "work",
  "exchange_visitor",
  "service",
  "other",
] as const;

const ENTRY_TYPES = ["single", "double", "multiple", "not_applicable"] as const;
const PAYMENT_MODES = [
  "pay_after_confirmation",
  "pay_now",
  "manual_offline",
  "free_consultation",
] as const;

/** Minor units to the plain number an admin types: `150000` becomes `1500`. */
function toMajor(minor: number): string {
  const major = minor / 100;
  return Number.isInteger(major) ? String(major) : major.toFixed(2);
}

/** Blank is "not set"; anything else must be a whole number >= 0. */
function parseDays(value: string): number | undefined | null {
  const text = value.trim();
  if (text === "") return undefined;
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

/* ------------------------------ publish toggle ----------------------------- */

/**
 * Publish or hide. Hiding a visa stops new bookings and removes it from the
 * public site; bookings that already exist keep working and keep their price.
 */
export function PublishToggle({
  kind,
  id,
  name,
  isPublished,
}: {
  kind: "destination" | "product";
  id: Id<"destinations"> | Id<"visaProducts">;
  name: string;
  isPublished: boolean;
}) {
  const setDestinationPublished = useMutation(api.destinations.setPublished);
  const setProductPublished = useMutation(api.visaProducts.setPublished);
  const [pending, setPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function apply(next: boolean) {
    setPending(true);
    try {
      if (kind === "destination") {
        await setDestinationPublished({
          destinationId: id as Id<"destinations">,
          isPublished: next,
        });
      } else {
        await setProductPublished({
          visaProductId: id as Id<"visaProducts">,
          isPublished: next,
        });
      }
      toast.success(next ? `${name} is now published.` : `${name} is now hidden.`);
    } catch (error) {
      toast.error(friendlyError(error, "Could not change the visibility."));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() => (isPublished ? setConfirmOpen(true) : void apply(true))}
      >
        {pending ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        ) : isPublished ? (
          <EyeOff className="size-3.5" aria-hidden />
        ) : (
          <Eye className="size-3.5" aria-hidden />
        )}
        {isPublished ? "Hide" : "Publish"}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Hide ${name}?`}
        description={
          kind === "product"
            ? "It disappears from the public site and cannot be booked. Bookings already made are not affected."
            : "It disappears from the public site, and so does everything under it. Bookings already made are not affected."
        }
        confirmLabel="Hide"
        destructive
        onConfirm={() => apply(false)}
      />
    </>
  );
}

/* ------------------------------ destinations ------------------------------ */

export function DestinationDialog({
  destination,
  trigger,
}: {
  destination?: Doc<"destinations">;
  trigger: ReactNode;
}) {
  const create = useMutation(api.destinations.create);
  const update = useMutation(api.destinations.update);
  const editing = !!destination;

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [name, setName] = useState(destination?.name ?? "");
  const [countryCode, setCountryCode] = useState(destination?.countryCode ?? "");
  const [flagEmoji, setFlagEmoji] = useState(destination?.flagEmoji ?? "");
  const [summary, setSummary] = useState(destination?.summary ?? "");
  const [region, setRegion] = useState(destination?.region ?? "");
  const [tagline, setTagline] = useState(destination?.tagline ?? "");
  const [isPopular, setIsPopular] = useState(destination?.isPopular ?? false);

  function reset() {
    setName(destination?.name ?? "");
    setCountryCode(destination?.countryCode ?? "");
    setFlagEmoji(destination?.flagEmoji ?? "");
    setSummary(destination?.summary ?? "");
    setRegion(destination?.region ?? "");
    setTagline(destination?.tagline ?? "");
    setIsPopular(destination?.isPopular ?? false);
    setError(null);
    setErrors({});
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    const next: Record<string, string> = {};
    if (name.trim().length < 2) next.name = "Enter the destination name.";
    if (!/^[A-Za-z]{2,3}$/.test(countryCode.trim())) {
      next.countryCode = "Use the 2 or 3 letter country code, such as US.";
    }
    if (!flagEmoji.trim()) next.flagEmoji = "Add a flag emoji.";
    if (summary.trim().length < 10) next.summary = "Write a short summary (a sentence).";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    setError(null);
    try {
      const fields = {
        name: name.trim(),
        countryCode: countryCode.trim(),
        flagEmoji: flagEmoji.trim(),
        summary: summary.trim(),
        region: region.trim() || undefined,
        tagline: tagline.trim() || undefined,
        isPopular,
      };
      if (destination) {
        await update({ destinationId: destination._id, ...fields });
        toast.success("Destination updated.");
      } else {
        await create(fields);
        toast.success("Destination added as a draft. Publish it when it is ready.");
      }
      setOpen(false);
    } catch (caught) {
      setError(friendlyError(caught, "Could not save the destination."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit destination" : "Add destination"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Changes are written to the audit log."
                : "New destinations start as drafts and stay off the public site until you publish them."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            <FieldGrid>
              <Field label="Name" required htmlFor="dest-name" error={errors.name}>
                <Input
                  id="dest-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field
                label="Country code"
                required
                htmlFor="dest-code"
                error={errors.countryCode}
              >
                <Input
                  id="dest-code"
                  value={countryCode}
                  maxLength={3}
                  onChange={(event) => setCountryCode(event.target.value)}
                />
              </Field>
              <Field label="Flag" required htmlFor="dest-flag" error={errors.flagEmoji}>
                <Input
                  id="dest-flag"
                  value={flagEmoji}
                  onChange={(event) => setFlagEmoji(event.target.value)}
                />
              </Field>
              <Field label="Region" htmlFor="dest-region">
                <Input
                  id="dest-region"
                  value={region}
                  onChange={(event) => setRegion(event.target.value)}
                />
              </Field>
            </FieldGrid>
            <Field label="Tagline" htmlFor="dest-tagline">
              <Input
                id="dest-tagline"
                value={tagline}
                onChange={(event) => setTagline(event.target.value)}
              />
            </Field>
            <Field label="Summary" required htmlFor="dest-summary" error={errors.summary}>
              <Textarea
                id="dest-summary"
                rows={3}
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
              />
            </Field>
            <div className="flex items-center gap-3">
              <Checkbox
                id="dest-popular"
                checked={isPopular}
                onCheckedChange={(value) => setIsPopular(value === true)}
              />
              <label htmlFor="dest-popular" className="text-sm">
                Show as a popular destination
              </label>
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {editing ? "Save changes" : "Add destination"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ visa products ----------------------------- */

export function ProductDialog({
  product,
  destinations,
  trigger,
}: {
  product?: Doc<"visaProducts">;
  destinations: { _id: Id<"destinations">; name: string; currency?: string }[];
  trigger: ReactNode;
}) {
  const create = useMutation(api.visaProducts.create);
  const update = useMutation(api.visaProducts.update);
  const editing = !!product;

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [destinationId, setDestinationId] = useState<string>(product?.destinationId ?? "");
  const [name, setName] = useState(product?.name ?? "");
  const [category, setCategory] = useState<string>(product?.category ?? "tourist");
  const [visaType, setVisaType] = useState(product?.visaType ?? "");
  const [shortDescription, setShortDescription] = useState(product?.shortDescription ?? "");
  const [entryType, setEntryType] = useState<string>(product?.entryType ?? "single");
  const [paymentMode, setPaymentMode] = useState<string>(
    product?.paymentMode ?? "pay_after_confirmation",
  );
  const [governmentFee, setGovernmentFee] = useState(
    product ? toMajor(product.governmentFee) : "",
  );
  const [serviceFee, setServiceFee] = useState(product ? toMajor(product.serviceFee) : "");
  const [additionalCharges, setAdditionalCharges] = useState(
    product ? toMajor(product.additionalCharges) : "0",
  );
  const [taxPercent, setTaxPercent] = useState(String(product?.taxPercent ?? 0));
  const [processingMin, setProcessingMin] = useState(
    product?.processingTimeMinDays?.toString() ?? "",
  );
  const [processingMax, setProcessingMax] = useState(
    product?.processingTimeMaxDays?.toString() ?? "",
  );
  const [validityDays, setValidityDays] = useState(product?.validityDays?.toString() ?? "");
  const [maxStayDays, setMaxStayDays] = useState(product?.maxStayDays?.toString() ?? "");
  const [officialSourceUrl, setOfficialSourceUrl] = useState(product?.officialSourceUrl ?? "");
  const [markVerified, setMarkVerified] = useState(false);

  function reset() {
    setDestinationId(product?.destinationId ?? "");
    setName(product?.name ?? "");
    setCategory(product?.category ?? "tourist");
    setVisaType(product?.visaType ?? "");
    setShortDescription(product?.shortDescription ?? "");
    setEntryType(product?.entryType ?? "single");
    setPaymentMode(product?.paymentMode ?? "pay_after_confirmation");
    setGovernmentFee(product ? toMajor(product.governmentFee) : "");
    setServiceFee(product ? toMajor(product.serviceFee) : "");
    setAdditionalCharges(product ? toMajor(product.additionalCharges) : "0");
    setTaxPercent(String(product?.taxPercent ?? 0));
    setProcessingMin(product?.processingTimeMinDays?.toString() ?? "");
    setProcessingMax(product?.processingTimeMaxDays?.toString() ?? "");
    setValidityDays(product?.validityDays?.toString() ?? "");
    setMaxStayDays(product?.maxStayDays?.toString() ?? "");
    setOfficialSourceUrl(product?.officialSourceUrl ?? "");
    setMarkVerified(false);
    setError(null);
    setErrors({});
  }

  const currency =
    product?.currency ??
    destinations.find((d) => d._id === destinationId)?.currency ??
    "INR";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    const next: Record<string, string> = {};
    if (!editing && !destinationId) next.destinationId = "Choose a destination.";
    if (name.trim().length < 2) next.name = "Enter the visa name.";
    if (visaType.trim().length < 2) next.visaType = "Enter the visa type, such as B1/B2.";
    if (shortDescription.trim().length < 10) {
      next.shortDescription = "Write a short description (a sentence).";
    }

    const gov = parseMoney(governmentFee);
    if (gov === null || gov < 0) next.governmentFee = "Enter the government fee (0 or more).";
    const service = parseMoney(serviceFee);
    if (service === null || service < 0) next.serviceFee = "Enter the service fee (0 or more).";
    const extra = parseMoney(additionalCharges || "0");
    if (extra === null || extra < 0) next.additionalCharges = "Enter 0 or more.";
    const tax = Number(taxPercent.trim() === "" ? "0" : taxPercent);
    if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
      next.taxPercent = "Tax must be between 0 and 100.";
    }

    const min = parseDays(processingMin);
    const max = parseDays(processingMax);
    const validity = parseDays(validityDays);
    const stay = parseDays(maxStayDays);
    if (min === null) next.processingMin = "Whole days only.";
    if (max === null) next.processingMax = "Whole days only.";
    if (validity === null) next.validityDays = "Whole days only.";
    if (stay === null) next.maxStayDays = "Whole days only.";
    if (typeof min === "number" && typeof max === "number" && min > max) {
      next.processingMax = "The longest time cannot be shorter than the shortest.";
    }
    if (officialSourceUrl.trim() && !/^https?:\/\//i.test(officialSourceUrl.trim())) {
      next.officialSourceUrl = "Start the link with https://.";
    }
    if (markVerified && !officialSourceUrl.trim()) {
      next.officialSourceUrl = "Add the official source before marking it verified.";
    }

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const fields = {
      name: name.trim(),
      category: category as (typeof VISA_CATEGORIES)[number],
      visaType: visaType.trim(),
      shortDescription: shortDescription.trim(),
      entryType: entryType as (typeof ENTRY_TYPES)[number],
      paymentMode: paymentMode as (typeof PAYMENT_MODES)[number],
      governmentFee: gov as number,
      serviceFee: service as number,
      additionalCharges: extra as number,
      taxPercent: tax,
      processingTimeMinDays: min ?? undefined,
      processingTimeMaxDays: max ?? undefined,
      validityDays: validity ?? undefined,
      maxStayDays: stay ?? undefined,
      officialSourceUrl: officialSourceUrl.trim() || undefined,
      lastVerifiedAt: markVerified ? Date.now() : undefined,
    };

    setSaving(true);
    setError(null);
    try {
      if (product) {
        await update({ visaProductId: product._id, ...fields });
        toast.success("Visa product updated. The change is in the audit log.");
      } else {
        await create({
          destinationId: destinationId as Id<"destinations">,
          ...fields,
        });
        toast.success("Visa product added as a draft. Publish it when it is ready.");
      }
      setOpen(false);
    } catch (caught) {
      setError(friendlyError(caught, "Could not save the visa product."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit visa product" : "Add visa product"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Every change, including prices, is written to the audit log."
                : "New products start as drafts and stay off the public site until you publish them."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            <FieldGrid>
              {editing ? (
                <Field label="Destination" hint="A product cannot be moved from here.">
                  <Input
                    value={
                      destinations.find((d) => d._id === destinationId)?.name ??
                      product?.destinationSlug ??
                      ""
                    }
                    readOnly
                    disabled
                  />
                </Field>
              ) : (
                <Field
                  label="Destination"
                  required
                  htmlFor="prod-destination"
                  error={errors.destinationId}
                >
                  <select
                    id="prod-destination"
                    value={destinationId}
                    onChange={(event) => setDestinationId(event.target.value)}
                    className={selectClass}
                  >
                    <option value="">Choose a destination</option>
                    {destinations.map((destination) => (
                      <option key={destination._id} value={destination._id}>
                        {destination.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Name" required htmlFor="prod-name" error={errors.name}>
                <Input
                  id="prod-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field label="Category" htmlFor="prod-category">
                <select
                  id="prod-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  className={selectClass}
                >
                  {VISA_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {titleCase(value)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Visa type" required htmlFor="prod-type" error={errors.visaType}>
                <Input
                  id="prod-type"
                  value={visaType}
                  onChange={(event) => setVisaType(event.target.value)}
                />
              </Field>
              <Field label="Entry" htmlFor="prod-entry">
                <select
                  id="prod-entry"
                  value={entryType}
                  onChange={(event) => setEntryType(event.target.value)}
                  className={selectClass}
                >
                  {ENTRY_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {titleCase(value)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Payment" htmlFor="prod-payment">
                <select
                  id="prod-payment"
                  value={paymentMode}
                  onChange={(event) => setPaymentMode(event.target.value)}
                  className={selectClass}
                >
                  {PAYMENT_MODES.map((value) => (
                    <option key={value} value={value}>
                      {titleCase(value)}
                    </option>
                  ))}
                </select>
              </Field>
            </FieldGrid>

            <Field
              label="Short description"
              required
              htmlFor="prod-description"
              error={errors.shortDescription}
            >
              <Textarea
                id="prod-description"
                rows={3}
                value={shortDescription}
                onChange={(event) => setShortDescription(event.target.value)}
              />
            </Field>

            <div className="space-y-3 rounded-lg border border-border p-4">
              <p className="text-sm font-medium">Prices ({currency})</p>
              <p className="text-xs text-muted-foreground">
                Price changes apply to new bookings only. Submitted bookings keep their
                frozen price.
              </p>
              <FieldGrid>
                <Field
                  label="Government fee"
                  required
                  htmlFor="prod-gov"
                  error={errors.governmentFee}
                  hint="In whole currency units, for example 1500."
                >
                  <Input
                    id="prod-gov"
                    inputMode="decimal"
                    value={governmentFee}
                    onChange={(event) => setGovernmentFee(event.target.value)}
                  />
                </Field>
                <Field
                  label="Service fee"
                  required
                  htmlFor="prod-service"
                  error={errors.serviceFee}
                >
                  <Input
                    id="prod-service"
                    inputMode="decimal"
                    value={serviceFee}
                    onChange={(event) => setServiceFee(event.target.value)}
                  />
                </Field>
                <Field
                  label="Additional charges"
                  htmlFor="prod-extra"
                  error={errors.additionalCharges}
                >
                  <Input
                    id="prod-extra"
                    inputMode="decimal"
                    value={additionalCharges}
                    onChange={(event) => setAdditionalCharges(event.target.value)}
                  />
                </Field>
                <Field label="Tax %" htmlFor="prod-tax" error={errors.taxPercent}>
                  <Input
                    id="prod-tax"
                    inputMode="decimal"
                    value={taxPercent}
                    onChange={(event) => setTaxPercent(event.target.value)}
                  />
                </Field>
              </FieldGrid>
            </div>

            <FieldGrid columns={3}>
              <Field label="Fastest (days)" htmlFor="prod-min" error={errors.processingMin}>
                <Input
                  id="prod-min"
                  inputMode="numeric"
                  value={processingMin}
                  onChange={(event) => setProcessingMin(event.target.value)}
                />
              </Field>
              <Field label="Slowest (days)" htmlFor="prod-max" error={errors.processingMax}>
                <Input
                  id="prod-max"
                  inputMode="numeric"
                  value={processingMax}
                  onChange={(event) => setProcessingMax(event.target.value)}
                />
              </Field>
              <Field label="Valid for (days)" htmlFor="prod-validity" error={errors.validityDays}>
                <Input
                  id="prod-validity"
                  inputMode="numeric"
                  value={validityDays}
                  onChange={(event) => setValidityDays(event.target.value)}
                />
              </Field>
              <Field label="Max stay (days)" htmlFor="prod-stay" error={errors.maxStayDays}>
                <Input
                  id="prod-stay"
                  inputMode="numeric"
                  value={maxStayDays}
                  onChange={(event) => setMaxStayDays(event.target.value)}
                />
              </Field>
            </FieldGrid>

            <Field
              label="Official source"
              htmlFor="prod-source"
              error={errors.officialSourceUrl}
              hint="Where these fees and times come from. A product shows “Sample data” until it has a source and a verification date."
            >
              <Input
                id="prod-source"
                type="url"
                value={officialSourceUrl}
                onChange={(event) => setOfficialSourceUrl(event.target.value)}
                placeholder="https://"
              />
            </Field>
            <div className="flex items-start gap-3">
              <Checkbox
                id="prod-verified"
                checked={markVerified}
                onCheckedChange={(value) => setMarkVerified(value === true)}
              />
              <label htmlFor="prod-verified" className="text-sm leading-tight">
                I checked these figures against the official source today
              </label>
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {editing ? "Save changes" : "Add visa product"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
