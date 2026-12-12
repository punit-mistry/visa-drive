import * as React from "react";

import { cn } from "@/lib/utils";

/** Large, tight-tracked step title with one muted helper line. */
export function StepHeading({
  title,
  description,
  aside,
  className,
}: {
  title: string;
  description?: string;
  aside?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4", className)}>
      <div className="min-w-0">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
        {description && (
          <p className="mt-1.5 text-sm text-muted-foreground sm:text-base">{description}</p>
        )}
      </div>
      {aside}
    </div>
  );
}
