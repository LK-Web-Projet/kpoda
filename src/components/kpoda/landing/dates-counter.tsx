"use client";

/** « Combien de dates gardez-vous dans la tête ? » : on coche ce qu'on paie, le compteur additionne. */
import { useState } from "react";
import { cn } from "@/lib/utils";

const CHOICES = [
  { id: "sbee", name: "Électricité", perYear: 12 },
  { id: "soneb", name: "Eau", perYear: 12 },
  { id: "loyer", name: "Loyer", perYear: 12 },
  { id: "net", name: "Internet", perYear: 12 },
  { id: "ecole", name: "Scolarité", perYear: 3 },
  { id: "tontine", name: "Tontine", perYear: 12 },
  { id: "auto", name: "Assurance auto", perYear: 1 },
  { id: "credit", name: "Crédit", perYear: 12 },
] as const;

type ChoiceId = (typeof CHOICES)[number]["id"];

export function DatesCounter() {
  const [on, setOn] = useState<ReadonlySet<ChoiceId>>(() => new Set<ChoiceId>(["sbee", "soneb", "loyer", "ecole"]));
  const dates = CHOICES.reduce((n, c) => n + (on.has(c.id) ? c.perYear : 0), 0);
  const toggle = (id: ChoiceId) =>
    setOn((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section aria-labelledby="combien" className="bg-background">
      <div className="mx-auto grid max-w-6xl items-center gap-9 px-4 py-14 sm:px-8 sm:py-24 lg:grid-cols-2 lg:gap-16">
        <div className="flex flex-col gap-5">
          <h2 id="combien" className="font-heading text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-[2.75rem]">
            Combien de dates gardez&#8209;vous dans la tête ?
          </h2>
          <p className="text-lg text-muted-foreground">Touchez ce que vous payez.</p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={on.has(c.id)}
                onClick={() => toggle(c.id)}
                className={cn(
                  "flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-control border-2 px-3.5 py-2.5 text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                  on.has(c.id) ? "border-primary bg-brand-50 dark:bg-primary/15" : "border-border bg-card hover:border-muted-foreground",
                )}
              >
                <span className="text-[17px] font-bold">{c.name}</span>
                <span className="text-sm text-muted-foreground">{c.perYear === 1 ? "1 fois par an" : `${c.perYear} fois par an`}</span>
              </button>
            ))}
          </div>
        </div>
        <div aria-live="polite" className="flex min-h-80 flex-col justify-center gap-2.5 rounded-[28px] bg-[#c2412b] p-8 text-white sm:p-12">
          <span className="font-heading text-[6rem] leading-[0.95] font-extrabold tracking-tighter tabular-nums sm:text-[10rem]">{dates}</span>
          <span className="max-w-[18ch] font-heading text-2xl leading-tight font-bold sm:text-[1.75rem]">
            {dates === 0 ? "Rien à retenir ? Touchez au moins un service." : `${dates === 1 ? "date par an à retenir." : "dates par an à retenir."} Kpoda le fait pour vous.`}
          </span>
        </div>
      </div>
    </section>
  );
}
