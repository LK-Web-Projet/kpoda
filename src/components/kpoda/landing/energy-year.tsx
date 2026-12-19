"use client";

/** « Entreprises » : électricité et eau mois par mois (barres empilées, un seul axe). Montants fictifs. */
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";

const ELEC = [41_200, 39_800, 46_500, 52_300, 49_900, 44_100, 38_700, 36_900, 38_200, 41_800, 58_400, 61_200];
const WATER = [9_800, 9_100, 11_200, 12_400, 10_900, 9_400, 8_800, 8_600, 9_000, 9_700, 10_800, 11_900];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** Échelle fixe : le haut du graphique ne bouge pas quand on masque une série. */
const SCALE = 76_000;

const fcfa = (n: number) => `${n.toLocaleString("fr-FR").replace(/\s/g, " ")} FCFA`;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export function EnergyYear() {
  const [elec, setElec] = useState(true);
  const [water, setWater] = useState(true);
  const [month, setMonth] = useState(10);

  const totals = MONTHS.map((_, i) => (elec ? ELEC[i] : 0) + (water ? WATER[i] : 0));
  const sum = totals.reduce((a, b) => a + b, 0);
  const peak = totals.indexOf(Math.max(...totals));
  /** Au moins une série reste affichée : masquer la dernière affiche l'autre. */
  const toggle = (which: "elec" | "water") => {
    const [on, other, set, setOther] = which === "elec" ? [elec, water, setElec, setWater] : [water, elec, setWater, setElec];
    if (on && !other) {
      set(false);
      setOther(true);
    } else set(!on);
  };

  const series = [
    { id: "elec" as const, label: "Électricité", on: elec, swatch: "bg-[#b45309]", border: "border-[#b45309]" },
    { id: "water" as const, label: "Eau", on: water, swatch: "bg-[#0284c7]", border: "border-[#0284c7]" },
  ];

  return (
    <section id="entreprises" aria-labelledby="entreprises-titre" className="scroll-mt-4 bg-[#bdeee6] text-stone-900">
      <div className="mx-auto grid max-w-6xl items-center gap-x-16 gap-y-10 px-4 py-14 sm:px-8 sm:py-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col items-start gap-5">
          <h2 id="entreprises-titre" className="font-heading text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-[2.75rem]">
            Au bureau aussi, l&apos;énergie se surveille toute l&apos;année
          </h2>
          <p className="max-w-[52ch] text-lg leading-relaxed text-[#1f3d39]">
            Boutique, bureau, atelier : voyez ce que l&apos;électricité et l&apos;eau vous coûtent mois par mois, repérez le mois qui dérape et préparez le suivant.
          </p>
          <dl className="flex flex-wrap gap-x-10 gap-y-4">
            {[
              ["Sur l'année", fcfa(sum)],
              ["Moyenne par mois", fcfa(Math.round(sum / 12))],
              ["Mois le plus cher", capital(MONTHS[peak])],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[15px] text-[#1f3d39]">{k}</dt>
                <dd className="mt-0.5 font-heading text-[1.75rem] font-extrabold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <Link
            href="/connexion"
            className="inline-flex min-h-13 items-center gap-2.5 rounded-control bg-stone-900 px-6 text-[17px] font-semibold text-white outline-none transition-colors hover:bg-stone-800 focus-visible:ring-3 focus-visible:ring-amber-500"
          >
            Suivre mes compteurs
            <ArrowRight aria-hidden className="size-5" />
          </Link>
        </div>

        <figure className="flex min-w-0 flex-col gap-4.5 rounded-[20px] bg-white p-4 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p aria-live="polite" className="text-[17px] font-semibold tabular-nums">
              {capital(MONTHS[month])} : {fcfa(totals[month])}
            </p>
            <div role="group" aria-label="Afficher" className="flex gap-2">
              {series.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.on}
                  onClick={() => toggle(s.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-stone-400 px-3.5 text-[15px] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-amber-500",
                    s.on ? "bg-[#dff6f1]" : "bg-transparent",
                  )}
                >
                  <span aria-hidden className={cn("size-3 rounded-[4px] border-2", s.border, s.on ? s.swatch : "bg-transparent")} />
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid h-64 grid-cols-12 gap-[clamp(3px,0.8vw,10px)]">
            {MONTHS.map((name, i) => {
              const e = elec ? (ELEC[i] / SCALE) * 100 : 0;
              const w = water ? (WATER[i] / SCALE) * 100 : 0;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={i === month}
                  aria-label={`${name} : ${fcfa(totals[i])}${elec && water ? ` (électricité ${fcfa(ELEC[i])}, eau ${fcfa(WATER[i])})` : ""}`}
                  onClick={() => setMonth(i)}
                  onMouseEnter={() => setMonth(i)}
                  className={cn(
                    "flex min-w-0 flex-col items-stretch rounded-lg pb-1 outline-none focus-visible:ring-3 focus-visible:ring-amber-500",
                    i === month ? "bg-[#dff6f1]" : "",
                  )}
                >
                  <span className="flex flex-1 flex-col justify-end gap-0.5 px-[12%]">
                    {water ? <span className="rounded-t-[4px] bg-[#0284c7] motion-safe:transition-[height]" style={{ height: `${w}%` }} /> : null}
                    {elec ? (
                      <span className={cn("bg-[#b45309] motion-safe:transition-[height]", water ? "" : "rounded-t-[4px]")} style={{ height: `${e}%` }} />
                    ) : null}
                  </span>
                  <span aria-hidden className="text-center text-[13px] leading-[22px] font-semibold">
                    {name[0].toUpperCase()}
                  </span>
                </button>
              );
            })}
          </div>
          <figcaption className="text-sm text-stone-600">Exemple avec des montants fictifs. Touchez un mois.</figcaption>
        </figure>
      </div>
    </section>
  );
}
