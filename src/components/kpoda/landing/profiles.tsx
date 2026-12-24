"use client";

/** « Vous êtes plutôt… » : un profil choisi montre ce que Kpoda fait pour lui et son équipe de départ. */
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Mascot, MASCOT_NAMES, type MascotId } from "@/components/kpoda/mascot";

type Profile = { label: string; ground: string; title: string; text: string; cta: string; team: readonly MascotId[] };

const PROFILES: readonly Profile[] = [
  {
    label: "Loin de la maison",
    ground: "bg-[#fde7c8]",
    title: "La maison de famille, suivie de n'importe où",
    text: "Vous payez pour vos parents depuis une autre ville ou un autre pays. Leur facture vous arrive dès sa sortie, et eux reçoivent aussi le rappel s'ils le veulent.",
    cta: "Suivre la maison de mes parents",
    team: ["sbee", "soneb", "net"],
  },
  {
    label: "Bailleur",
    ground: "bg-[#dfe3ff]",
    title: "Tous vos logements dans une seule liste",
    text: "Un nom par logement, un filtre, une recherche. Vous voyez quel compteur a une facture impayée sans vous déplacer, et le loyer a son propre rappel.",
    cta: "Ajouter mes logements",
    team: ["sbee", "soneb", "loyer"],
  },
  {
    label: "Parent",
    ground: "bg-[#fbdbe8]",
    title: "La rentrée, les tranches, la cantine",
    text: "Vous notez chaque tranche une fois. Le rappel arrive trois jours avant, pendant qu'il est encore temps de s'organiser.",
    cta: "Ajouter une scolarité",
    team: ["ecole", "sbee", "soneb"],
  },
  {
    label: "Commerçant",
    ground: "bg-[#fdeebb]",
    title: "La boutique reste allumée",
    text: "Une coupure, c'est un congélateur perdu et des clients qui repartent. Kpoda vous prévient avant, et vous montre ce que l'énergie vous coûte chaque mois.",
    cta: "Suivre ma boutique",
    team: ["sbee", "soneb", "net", "loyer"],
  },
  {
    label: "En colocation",
    ground: "bg-[#d5f2ec]",
    title: "Une facture, plusieurs têtes au courant",
    text: "Vous partagez un service avec les autres. Chacun voit le montant et la date, et chacun reçoit le rappel.",
    cta: "Partager une facture",
    team: ["sbee", "soneb", "net", "loyer"],
  },
  {
    label: "Dans une tontine",
    ground: "bg-[#fbdcc8]",
    title: "Votre tour arrive, vous êtes prêt",
    text: "Cotisation du mois ou du trimestre : donnez la première date, Kpoda compte les suivantes.",
    cta: "Ajouter ma tontine",
    team: ["tontine"],
  },
];

export function Profiles() {
  const [picked, setPicked] = useState(0);
  const p = PROFILES[picked];
  return (
    <section id="pour-qui" aria-labelledby="pour-qui-titre" className="scroll-mt-4 bg-card">
      <div className="mx-auto flex max-w-6xl flex-col gap-7 px-4 py-14 sm:px-8 sm:py-24">
        <h2 id="pour-qui-titre" className="font-heading text-3xl leading-tight font-extrabold tracking-tight sm:text-[2.75rem]">
          Vous êtes plutôt…
        </h2>
        <div role="group" aria-label="Choisir un profil" className="flex flex-wrap gap-2">
          {PROFILES.map((x, i) => (
            <button
              key={x.label}
              type="button"
              aria-pressed={i === picked}
              onClick={() => setPicked(i)}
              className={cn(
                "min-h-13 rounded-full border-2 px-5 text-[17px] font-bold outline-none transition-[transform,background-color] focus-visible:ring-3 focus-visible:ring-amber-400 motion-safe:hover:-translate-y-0.5",
                i === picked ? "border-foreground bg-foreground text-background" : "border-stone-400 bg-card text-foreground",
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
        <div aria-live="polite" className={cn("grid items-center gap-x-14 gap-y-7 rounded-[28px] p-6 text-stone-900 sm:p-12 lg:grid-cols-2", p.ground)}>
          <div className="flex flex-col items-start gap-4">
            <h3 className="font-heading text-[1.625rem] leading-tight font-extrabold tracking-tight text-balance sm:text-4xl">{p.title}</h3>
            <p className="max-w-[48ch] text-lg leading-relaxed text-stone-800">{p.text}</p>
            <Link
              href="/connexion"
              className="inline-flex min-h-13 items-center gap-2.5 rounded-control bg-indigo-700 px-6 text-[17px] font-semibold text-white outline-none transition-colors hover:bg-indigo-800 focus-visible:ring-3 focus-visible:ring-amber-400"
            >
              {p.cta}
              <ArrowRight aria-hidden className="size-5" />
            </Link>
          </div>
          <div className="flex flex-col gap-3.5">
            <p className="text-base font-semibold text-stone-800">Votre équipe de départ</p>
            <ul className="flex flex-wrap items-end gap-4.5">
              {p.team.map((id) => (
                <li key={id} className="flex w-24 flex-col items-center gap-2 sm:w-26">
                  <Mascot id={id} className="w-full" />
                  <span className="text-base font-bold">{MASCOT_NAMES[id]}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
