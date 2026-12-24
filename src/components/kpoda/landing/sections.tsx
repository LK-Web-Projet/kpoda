/** Sections fixes de la page de présentation : « Comment ça marche », questions, appel final. */
import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Mascot, MASCOTS, type MascotId } from "@/components/kpoda/mascot";

const STEPS: ReadonlyArray<{ mascot: MascotId; title: string; text: string; ground: string }> = [
  {
    mascot: "soneb",
    title: "Donnez la référence",
    text: "Elle est sur la facture. Kpoda la vérifie tout de suite. Pour un loyer ou une tontine, un nom et une date suffisent.",
    ground: "bg-[#d8effb]",
  },
  {
    mascot: "sbee",
    title: "Laissez-nous surveiller",
    text: "Nouvelle facture, date qui approche, retard : vous recevez un message sur WhatsApp, par email ou en notification.",
    ground: "bg-[#fdeebb]",
  },
  {
    mascot: "tontine",
    title: "Payez comme d'habitude",
    text: "Sur le site officiel, ou de la main à la main. Votre argent ne passe jamais par Kpoda.",
    ground: "bg-[#fbdcc8]",
  },
];

export function HowItWorks() {
  return (
    <section id="comment" aria-labelledby="comment-titre" className="scroll-mt-4 bg-background">
      <div className="mx-auto flex max-w-6xl flex-col gap-9 px-4 py-14 sm:px-8 sm:py-24">
        <h2 id="comment-titre" className="max-w-[20ch] font-heading text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-[2.75rem]">
          Vous les présentez une fois, elles se tiennent bien
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className={cn("flex flex-col gap-3.5 rounded-[22px] p-6.5 text-stone-900", s.ground)}>
              <Mascot id={s.mascot} className="w-23" />
              <h3 className="font-heading text-2xl leading-tight font-extrabold">
                <span className="sr-only">Étape {i + 1} : </span>
                {s.title}
              </h3>
              <p className="text-[17px] leading-normal text-stone-800">{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const QUESTIONS: ReadonlyArray<readonly [string, string]> = [
  ["Est-ce que je paie dans Kpoda ?", "Non. Kpoda vous prévient et vous amène sur le site de paiement officiel. Votre argent ne passe jamais par nous."],
  [
    "Je ne vis pas au Bénin. Ça marche ?",
    "Oui. Il suffit de la référence du compteur, écrite sur la facture. Vous vous connectez avec Google ou votre email, d'où que vous soyez.",
  ],
  [
    "Mon proche doit-il créer un compte ?",
    "Pas pour recevoir les rappels par WhatsApp ou par email. Pour voir les factures dans son propre compte, il ouvre un compte gratuit et accepte le partage.",
  ],
  ["Qui peut voir mes factures ?", "Vous, et les personnes que vous choisissez, service par service. Vous pouvez arrêter le partage à tout moment."],
  [
    "Kpoda appartient-il à la SBEE ou à la SONEB ?",
    "Non. Kpoda est indépendant, ce n'est pas un service officiel de la SBEE ni de la SONEB. Les montants et les dates viennent de leurs plateformes publiques.",
  ],
  ["Combien ça coûte ?", "Rien. Kpoda est gratuit, et ne touche jamais à votre argent : vous payez directement le fournisseur."],
];

export function Questions() {
  return (
    <section id="questions" aria-labelledby="questions-titre" className="scroll-mt-4 bg-card">
      <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-4 py-14 sm:px-8 sm:py-24 lg:grid-cols-2">
        <h2 id="questions-titre" className="font-heading text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-[2.75rem]">
          Ce qu&apos;on nous demande avant de commencer
        </h2>
        <div className="flex flex-col">
          {QUESTIONS.map(([q, a], i) => (
            <details key={q} open={i === 0} className="group border-b border-border py-4.5">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-lg font-semibold outline-none focus-visible:ring-3 focus-visible:ring-amber-400 [&::-webkit-details-marker]:hidden">
                {q}
                <Plus aria-hidden className="size-5.5 shrink-0 motion-safe:transition-transform group-open:rotate-45" />
              </summary>
              <p className="mt-2 mb-1 max-w-[60ch] text-[17px] leading-relaxed text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinalCall() {
  return (
    <section aria-labelledby="commencer" className="overflow-hidden bg-hero pt-14 text-hero-foreground sm:pt-24">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-5.5 px-4 text-center sm:px-8">
        <h2 id="commencer" className="max-w-[17ch] font-heading text-[2.1rem] leading-[1.05] font-extrabold tracking-tight text-balance sm:text-6xl">
          Mettez vos factures au pas.
        </h2>
        <p className="max-w-[44ch] text-lg text-indigo-100 sm:text-xl">Un premier service en quelques minutes, gratuitement.</p>
        <Link
          href="/connexion"
          className="inline-flex min-h-13 items-center gap-2.5 rounded-control bg-white px-6 text-[17px] font-semibold text-indigo-900 outline-none transition-colors hover:bg-indigo-50 focus-visible:ring-3 focus-visible:ring-amber-400"
        >
          Commencer gratuitement
          <ArrowRight aria-hidden className="size-5" />
        </Link>
        <div aria-hidden className="mt-7 -mb-4.5 flex w-full justify-center gap-[clamp(4px,2vw,24px)]">
          {MASCOTS.map((id) => (
            <Mascot key={id} id={id} className="min-w-0 flex-[0_1_120px]" />
          ))}
        </div>
      </div>
    </section>
  );
}
