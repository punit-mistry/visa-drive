"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";

export interface RadioCardOption {
  value: string;
  title: string;
  description?: string;
}

/**
 * A small set of options as bordered cards: title plus a one-line description,
 * checked = primary border and a tick. Built on the shadcn RadioGroup, so it
 * keeps arrow-key navigation and the radio semantics.
 */
export function RadioCards({
  options,
  value,
  onValueChange,
  disabled,
  className,
  columns = 2,
  ...aria
}: {
  options: readonly RadioCardOption[];
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  columns?: 1 | 2 | 3;
} & Pick<React.ComponentProps<typeof RadioGroup>, "aria-invalid" | "aria-describedby" | "aria-label">) {
  const id = React.useId();
  return (
    <RadioGroup
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      className={cn(
        "grid gap-2.5",
        columns === 1 && "grid-cols-1",
        columns === 2 && "grid-cols-1 sm:grid-cols-2",
        columns === 3 && "grid-cols-1 sm:grid-cols-3",
        className,
      )}
      {...aria}
    >
      {options.map((option) => {
        const itemId = `${id}-${option.value}`;
        return (
          <Label
            key={option.value}
            htmlFor={itemId}
            className={cn(
              "group/card relative flex cursor-pointer items-start gap-3 rounded-2xl border border-border bg-card p-4 font-normal transition-colors hover:bg-surface",
              "has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:ring-1 has-[[data-state=checked]]:ring-primary",
              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <RadioGroupItem id={itemId} value={option.value} className="sr-only" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium leading-snug">{option.title}</span>
              {option.description && (
                <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                  {option.description}
                </span>
              )}
            </span>
            <span
              aria-hidden
              className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border bg-card text-transparent transition-colors group-has-[[data-state=checked]]/card:border-primary group-has-[[data-state=checked]]/card:bg-primary group-has-[[data-state=checked]]/card:text-primary-foreground"
            >
              <Check className="size-3" strokeWidth={3} />
            </span>
          </Label>
        );
      })}
    </RadioGroup>
  );
}
