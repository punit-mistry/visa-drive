import type { ReactNode } from "react";

import { FadeIn } from "@/components/marketing/reveal";

/**
 * Masthead for the secondary marketing pages: light, centred, one heading and
 * one muted line. Same scale as the home page section headings.
 */
export function PageHero({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="bg-background pb-16 pt-24 md:pb-20 md:pt-32">
      <div className="container-page">
        <FadeIn className="mx-auto max-w-3xl text-center">
          {eyebrow && <p className="text-eyebrow">{eyebrow}</p>}
          <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            {title}
          </h1>
          {description && (
            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">
              {description}
            </p>
          )}
          {actions && (
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              {actions}
            </div>
          )}
        </FadeIn>
      </div>
    </section>
  );
}
