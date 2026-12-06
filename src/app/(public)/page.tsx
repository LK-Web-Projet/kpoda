import { BellRing, CircleCheck, MessageCircle, ShieldCheck, Users, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CategoryIcon, type ServiceCategory } from "@/components/kpoda/category-icon";
import { buttonVariants } from "@/components/ui/button";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";

export const metadata: Metadata = { title: { absolute: "Kpoda – Ne ratez plus aucune facture" } };

const FEATURES = [
  { icon: BellRing, title: "Prévenu à temps", text: "Un message (WhatsApp ou email) avant chaque date limite, et dès qu'une nouvelle facture arrive." },
  { icon: Wallet, title: "Tout au même endroit", text: "Électricité, eau, loyer, scolarité, tontine : le total à payer en un coup d'œil." },
  { icon: Users, title: "Pour toute la famille", text: "Suivez aussi la facture de vos parents, et prévenez un proche qui paie pour vous." },
] as const;

const SERVICES: ReadonlyArray<{ category: ServiceCategory; label: string }> = [
  { category: "electricity", label: "SBEE" },
  { category: "water", label: "SONEB" },
  { category: "housing", label: "Loyer" },
  { category: "school", label: "Scolarité" },
  { category: "subscription", label: "Abonnements" },
];

/** Page publique : présentation et inscription (une action principale : « Commencer »). */
export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <div className="flex flex-col gap-14 py-4 sm:py-10">
      <Suspense fallback={null}>
        <Notice searchParams={searchParams} />
      </Suspense>

      <section className="flex flex-col items-start gap-6">
        <h1 className="max-w-2xl font-heading text-4xl font-extrabold leading-tight sm:text-5xl">Ne ratez plus aucune facture.</h1>
        <p className="max-w-xl text-lg text-muted-foreground sm:text-xl">
          Kpoda surveille vos factures SBEE, SONEB, votre loyer et vos autres échéances, et vous prévient avant la date limite, sur WhatsApp ou par email.
        </p>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Link href="/connexion" className={buttonVariants({ size: "lg", className: "w-full sm:w-auto" })}>
            Commencer gratuitement
          </Link>
          <Suspense fallback={null}>
            <WhatsAppButton />
          </Suspense>
        </div>
        <ul className="flex flex-wrap gap-3" aria-label="Services suivis">
          {SERVICES.map((s) => (
            <li key={s.label} className="flex items-center gap-2 rounded-full bg-card py-1 pl-1 pr-3 ring-1 ring-border">
              <CategoryIcon category={s.category} size="sm" />
              <span className="text-sm font-semibold">{s.label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="pourquoi" className="flex flex-col gap-4">
        <h2 id="pourquoi" className="sr-only">
          Pourquoi Kpoda
        </h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <li key={f.title} className="flex flex-col gap-2 rounded-card bg-card p-5 ring-1 ring-border">
              <f.icon aria-hidden className="size-7 text-primary" />
              <h3 className="font-heading text-lg font-bold">{f.title}</h3>
              <p className="text-base text-muted-foreground">{f.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="comment" className="flex flex-col gap-4">
        <h2 id="comment" className="font-heading text-2xl font-bold">
          Comment ça marche ?
        </h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            "Connectez-vous avec WhatsApp, Google ou votre email.",
            "Ajoutez votre référence SBEE ou SONEB : nous la vérifions tout de suite.",
            "Recevez vos rappels sur WhatsApp ou par email, et payez sur le site officiel.",
          ].map((step, i) => (
            <li key={step} className="flex gap-3 rounded-card bg-card p-5 ring-1 ring-border">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{i + 1}</span>
              <span className="text-base">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="flex flex-col gap-2 rounded-card bg-muted p-5 text-base">
        <p className="flex items-start gap-2 font-semibold">
          <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          Gratuit, et Kpoda ne touche jamais à votre argent.
        </p>
        <p className="text-muted-foreground">
          Vous payez directement le fournisseur. Kpoda n&apos;est pas un service officiel de la SBEE ni de la SONEB : les informations
          viennent de leurs plateformes publiques.
        </p>
      </section>
    </div>
  );
}

/** « Continuer avec WhatsApp », seulement si WhatsApp n'est pas en pause (lu à la demande, jamais au build). */
async function WhatsAppButton() {
  await connection();
  if (!isWhatsAppEnabled()) return null;
  return (
    <Link href="/connexion" className={buttonVariants({ variant: "outline", size: "lg", className: "w-full sm:w-auto" })}>
      <MessageCircle aria-hidden />
      Continuer avec WhatsApp
    </Link>
  );
}

async function Notice({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const { compte } = await searchParams;
  if (compte !== "supprime") return null;
  return (
    <p role="status" className="flex items-center gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
      <CircleCheck aria-hidden className="size-5" /> Votre compte a été supprimé. Merci d&apos;avoir utilisé Kpoda.
    </p>
  );
}
