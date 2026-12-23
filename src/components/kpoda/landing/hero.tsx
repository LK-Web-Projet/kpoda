"use client";

/**
 * Haut de la page d'accueil : « Sans Kpoda », les factures courent dans tous les sens ;
 * « Avec Kpoda », elles se rangent et sourient. La page passe d'elle-même à « Avec » après
 * quelques secondes, sauf si la personne a déjà touché le bouton.
 */
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Mascot, MASCOT_NAMES, MASCOTS, type MascotId } from "@/components/kpoda/mascot";

/** Où chacun traîne quand rien n'est rangé. */
const CHAOS: Record<MascotId, string> = {
  sbee: "translate(6%, 2px) rotate(-18deg)",
  soneb: "translate(-12%, -34px) rotate(14deg)",
  loyer: "translate(10%, 4px) rotate(9deg)",
  net: "translate(-6%, -22px) rotate(-12deg)",
  ecole: "translate(8%, -4px) rotate(20deg)",
  tontine: "translate(-10%, -14px) rotate(-9deg)",
};

const TAGS: Record<MascotId, { without: string; with: string }> = {
  sbee: { without: "En retard", with: "Payée lundi" },
  soneb: { without: "Coupure demain ?", with: "Dans 3 jours" },
  loyer: { without: "Le 5 ou le 15 ?", with: "Payé" },
  net: { without: "Plus d'internet", with: "Dans 7 jours" },
  ecole: { without: "Papier perdu", with: "Le 10 janvier" },
  tontine: { without: "C'était hier", with: "Dimanche" },
};

export function LandingHero({ secondaryAction }: { secondaryAction?: ReactNode }) {
  const [withKpoda, setWithKpoda] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (touched) return;
    const timer = setTimeout(() => setWithKpoda(true), 2600);
    return () => clearTimeout(timer);
  }, [touched]);

  const choose = (value: boolean) => {
    setTouched(true);
    setWithKpoda(value);
  };

  return (
    <section aria-labelledby="titre" className="overflow-x-clip bg-hero text-hero-foreground">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-5 px-4 pt-10 text-center sm:px-8 sm:pt-14">
        <h1 id="titre" className="max-w-[15ch] font-heading text-[2.4rem] leading-[1.02] font-extrabold tracking-tight text-balance sm:text-6xl lg:text-7xl">
          {withKpoda ? "Vos factures, enfin bien rangées." : "Vos factures courent dans tous les sens ?"}
        </h1>
        <p className="min-h-[3em] max-w-[54ch] text-lg text-balance text-indigo-100 sm:text-xl">
          {withKpoda
            ? "Kpoda connaît chaque date et vous prévient avant, sur WhatsApp, par email ou en notification."
            : "Un papier perdu, une date oubliée, et c'est la coupure. Il y a plus simple."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3.5">
          <div role="group" aria-label="Comparer" className="flex gap-1 rounded-full bg-indigo-950/40 p-1.5">
            {[
              [false, "Sans Kpoda"],
              [true, "Avec Kpoda"],
            ].map(([value, label]) => (
              <button
                key={String(label)}
                type="button"
                aria-pressed={withKpoda === value}
                onClick={() => choose(value as boolean)}
                className={cn(
                  "min-h-12 rounded-full px-5 text-base font-bold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-amber-400 sm:px-6",
                  withKpoda === value ? "bg-white text-indigo-900" : "text-white hover:bg-white/10",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <Link
            href="/connexion"
            className="inline-flex min-h-13 items-center gap-2.5 rounded-control bg-white px-6 text-base font-semibold text-indigo-900 outline-none transition-colors hover:bg-indigo-50 focus-visible:ring-3 focus-visible:ring-amber-400"
          >
            Commencer gratuitement
            <ArrowRight aria-hidden className="size-5" />
          </Link>
          {secondaryAction}
        </div>
      </div>

      <ul aria-label="Vos factures" className="mx-auto grid max-w-6xl grid-cols-3 gap-x-3 gap-y-8 px-4 pt-12 pb-14 sm:grid-cols-6 sm:gap-x-6 sm:px-8 sm:pt-16 sm:pb-20">
        {MASCOTS.map((id, i) => (
          <li key={id} className="flex min-w-0 flex-col items-center gap-3.5">
            <div
              className="w-full max-w-[150px] transition-transform duration-600 ease-[cubic-bezier(0.3,1.5,0.5,1)] motion-reduce:transition-none"
              style={{ transform: withKpoda ? "none" : CHAOS[id] }}
            >
              <div className={withKpoda ? "motion-safe:animate-hop" : "motion-safe:animate-tremble"} style={{ animationDelay: `${-i * 0.37}s` }}>
                <Mascot id={id} mood={withKpoda ? "calm" : "panic"} />
              </div>
            </div>
            <span className="font-heading text-lg font-extrabold">{MASCOT_NAMES[id]}</span>
            <span
              className={cn(
                "-mt-2 rounded-2xl px-3 py-1.5 text-center text-[15px] leading-tight font-bold transition-colors",
                withKpoda ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800",
              )}
            >
              {withKpoda ? TAGS[id].with : TAGS[id].without}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
