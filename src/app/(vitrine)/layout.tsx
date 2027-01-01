import Link from "next/link";
import { PublicFooter } from "@/components/kpoda/public-footer";
import { SkipLink } from "@/components/kpoda/skip-link";
import { VisitBeacon } from "@/components/kpoda/visit-beacon";

const ANCHORS = [
  { href: "#pour-qui", label: "Pour qui ?" },
  { href: "#entreprises", label: "Entreprises" },
  { href: "#comment", label: "Comment ça marche" },
  { href: "#questions", label: "Questions" },
] as const;

const focus = "outline-none focus-visible:ring-3 focus-visible:ring-amber-400";

/** Page de présentation : en-tête indigo qui se fond dans le haut de page, pied commun aux pages publiques. */
export default function VitrineLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SkipLink />
      <VisitBeacon />
      <header className="bg-hero text-hero-foreground">
        <div className="mx-auto flex min-h-18 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-8">
          <Link href="/" aria-label="Kpoda, accueil" className={`inline-flex min-h-11 items-center rounded-control font-heading text-[1.625rem] font-extrabold tracking-tight ${focus}`}>
            Kpoda<span className="text-amber-300">.</span>
          </Link>
          <nav aria-label="Rubriques" className="hidden md:block">
            <ul className="flex gap-7">
              {ANCHORS.map((a) => (
                <li key={a.href}>
                  <a href={a.href} className={`rounded-sm text-base font-medium text-indigo-100 hover:text-white ${focus}`}>
                    {a.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <Link
            href="/connexion"
            className={`inline-flex min-h-11 items-center rounded-control border-[1.5px] border-white/70 px-4.5 text-base font-semibold text-white transition-colors hover:bg-white/10 ${focus}`}
          >
            Se connecter
          </Link>
        </div>
      </header>
      <main id="contenu" className="flex w-full flex-1 flex-col">
        {children}
      </main>
      <PublicFooter wide />
    </>
  );
}
