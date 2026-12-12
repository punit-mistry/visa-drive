"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export interface StepperStep {
  id: number;
  label: string;
}

/**
 * Numbered circles joined by a thin line. Completed = tick in primary,
 * current = primary ring, upcoming = muted. Titles sit under the circles on
 * desktop; on mobile it collapses to "Step 2 of 3 · Travellers".
 *
 * A step is clickable only when `canSelect(id)` says so, so each page keeps
 * control of where it already allows navigating.
 */
export function Stepper({
  steps,
  current,
  completed,
  canSelect,
  onSelect,
  disabled,
  className,
}: {
  steps: StepperStep[];
  current: number;
  /** Steps shown as done. Defaults to everything before `current`. */
  completed?: (id: number) => boolean;
  canSelect?: (id: number) => boolean;
  onSelect?: (id: number) => void;
  disabled?: boolean;
  className?: string;
}) {
  const currentStep = steps.find((s) => s.id === current);
  const isDone = (id: number) =>
    id !== current && (completed ? completed(id) : id < current);

  return (
    <nav aria-label="Booking steps" className={className}>
      <p className="text-sm font-medium sm:hidden">
        Step {steps.findIndex((s) => s.id === current) + 1} of {steps.length}
        <span className="text-muted-foreground"> · {currentStep?.label}</span>
      </p>

      <ol className="mt-3 flex items-start sm:mt-0">
        {steps.map((step, index) => {
          const active = step.id === current;
          const done = isDone(step.id);
          const last = index === steps.length - 1;
          const clickable = !!onSelect && !active && !disabled && (canSelect?.(step.id) ?? false);

          const circle = cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums transition-colors",
            active
              ? "border-2 border-primary bg-card text-primary ring-4 ring-primary/15"
              : done
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground",
          );
          const content = done ? <Check className="size-4" aria-hidden /> : index + 1;

          return (
            <li
              key={step.id}
              aria-current={active ? "step" : undefined}
              className={cn("flex flex-col", !last && "flex-1")}
            >
              <div className="flex items-center">
                {clickable ? (
                  <button
                    type="button"
                    onClick={() => onSelect?.(step.id)}
                    aria-label={`Go to step ${index + 1}: ${step.label}`}
                    className={cn(circle, "focus-brand cursor-pointer hover:opacity-90")}
                  >
                    {content}
                  </button>
                ) : (
                  <span className={circle}>{content}</span>
                )}
                {!last && (
                  <span
                    aria-hidden
                    className={cn(
                      "mx-2 h-px flex-1 transition-colors",
                      done ? "bg-primary" : "bg-border",
                    )}
                  />
                )}
              </div>
              <span
                className={cn(
                  "mt-2 hidden text-xs font-medium sm:block",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
