import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Page not found",
  description: "That page does not exist. Here is where to go instead.",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <section className="bg-background py-24 md:py-40">
      <div className="container-page">
        <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
          <p className="text-eyebrow">Error 404</p>
          <h1 className="mt-3 text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            We can&rsquo;t find that page.
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
            The link may be broken, or the page has moved.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Button
              asChild
              size="lg"
              className="h-12 rounded-full px-8 text-[15px] font-semibold"
            >
              <Link href="/">
                Back to home
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 rounded-full px-8 text-[15px] font-semibold"
            >
              <Link href="/destinations">Browse destinations</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
