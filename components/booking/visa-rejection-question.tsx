"use client";

import * as React from "react";

import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { MIN_REJECTION_NOTE_LENGTH } from "@/lib/helpers/appointment-dates";
import { cn } from "@/lib/utils";

export const REJECTION_NOTE_MAX = 1000;

export interface VisaRejectionValue {
  /** null until the applicant answers. */
  hasRejection: boolean | null;
  note: string;
}

/** Plain-language problem with an answer, or null when it is fine. */
export function validateVisaRejection(
  value: VisaRejectionValue,
): { field: "answer" | "note"; message: string } | null {
  if (value.hasRejection === null) {
    return { field: "answer", message: "Please answer this question." };
  }
  if (value.hasRejection && value.note.trim().length < MIN_REJECTION_NOTE_LENGTH) {
    return {
      field: "note",
      message: "Tell us briefly about the previous visa rejection.",
    };
  }
  return null;
}

export function VisaRejectionQuestion({
  value,
  onChange,
  disabled = false,
  showErrors = false,
  className,
}: {
  value: VisaRejectionValue;
  onChange: (next: VisaRejectionValue) => void;
  disabled?: boolean;
  /** Turn on inline validation (after a save attempt or on blur). */
  showErrors?: boolean;
  className?: string;
}) {
  const id = React.useId();
  const [noteTouched, setNoteTouched] = React.useState(false);
  const problem = validateVisaRejection(value);
  const answerError = showErrors && problem?.field === "answer" ? problem.message : undefined;
  const noteError =
    (showErrors || noteTouched) && problem?.field === "note" ? problem.message : undefined;

  return (
    <fieldset className={cn("space-y-3", className)} disabled={disabled}>
      <legend className="text-[13px] font-medium text-foreground">
        Have you ever been rejected or refused a visa?
        <span className="text-destructive" aria-label="required">
          *
        </span>
      </legend>

      <RadioGroup
        value={value.hasRejection === null ? "" : value.hasRejection ? "yes" : "no"}
        onValueChange={(next) =>
          onChange({
            hasRejection: next === "yes",
            note: next === "yes" ? value.note : "",
          })
        }
        className="grid grid-cols-2 gap-2 sm:max-w-xs"
        aria-invalid={answerError ? true : undefined}
        aria-describedby={answerError ? `${id}-answer-error` : undefined}
      >
        {[
          { v: "no", label: "No" },
          { v: "yes", label: "Yes" },
        ].map((option) => (
          <Label
            key={option.v}
            htmlFor={`${id}-${option.v}`}
            className="focus-within:ring-ring/50 flex cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-medium has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-brand-tint focus-within:ring-2"
          >
            <RadioGroupItem id={`${id}-${option.v}`} value={option.v} />
            {option.label}
          </Label>
        ))}
      </RadioGroup>

      {answerError && (
        <p id={`${id}-answer-error`} role="alert" className="text-xs text-destructive">
          {answerError}
        </p>
      )}

      <p className="text-xs leading-relaxed text-muted-foreground">
        Declaring a refusal now avoids delays later. It does not stop you booking.
      </p>

      {value.hasRejection === true && (
        <div className="animate-fade-up space-y-1.5">
          <Label htmlFor={`${id}-note`} className="text-[13px] font-medium">
            What happened?
            <span className="text-destructive" aria-label="required">
              *
            </span>
          </Label>
          <Textarea
            id={`${id}-note`}
            rows={3}
            maxLength={REJECTION_NOTE_MAX}
            value={value.note}
            onChange={(event) => onChange({ ...value, note: event.target.value })}
            onBlur={() => setNoteTouched(true)}
            aria-invalid={noteError ? true : undefined}
            aria-describedby={`${id}-note-${noteError ? "error" : "hint"}`}
            placeholder="Schengen visa refused in 2023, insufficient funds shown."
          />
          {noteError ? (
            <p id={`${id}-note-error`} role="alert" className="text-xs text-destructive">
              {noteError}
            </p>
          ) : (
            <p id={`${id}-note-hint`} className="text-xs text-muted-foreground">
              Which country, roughly when, and the reason given.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
