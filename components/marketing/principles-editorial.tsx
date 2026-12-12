import { Reveal, RevealItem } from "@/components/marketing/reveal";
import { VALUE_PROPS } from "@/lib/constants/site";

/**
 * Why VisaDrive, as a card grid.
 *
 * Reads the client's own value propositions from `VALUE_PROPS` and prints
 * them as written — no approval rates, no headline statistics, no timelines.
 */
export function PrinciplesEditorial({
  tone = "surface",
}: {
  tone?: "surface" | "background";
}) {
  return (
    <section
      className={`${tone === "surface" ? "bg-surface" : "bg-background"} py-16 md:py-28`}
    >
      <div className="container-page">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
            Straight answers, careful work.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            A private consultancy, not a form filler.
          </p>
        </Reveal>

        <ul className="mt-14 grid gap-5 sm:grid-cols-2">
          {VALUE_PROPS.map((prop, index) => (
            <RevealItem as="li" key={prop.title} index={index % 2} className="flex">
              <div className="w-full rounded-3xl border border-border bg-card p-8">
                <h3 className="text-xl font-semibold tracking-tight text-foreground">
                  {prop.title}
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
                  {prop.body}
                </p>
              </div>
            </RevealItem>
          ))}
        </ul>
      </div>
    </section>
  );
}
