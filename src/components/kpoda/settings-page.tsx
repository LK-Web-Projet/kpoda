/**
 * Mise en page des Réglages : la liste des rubriques (/parametres), et le cadre de chaque rubrique.
 * Une rubrique = une page : peu de choses à la fois, et un seul bouton « Enregistrer » par sujet.
 */
import { ArrowLeft, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SettingsRow = {
  href: string;
  label: string;
  /** Où on en est (« Par email, à 8 h ») ; sinon, ce qu'on y trouve. */
  hint: string;
  icon: LucideIcon;
  /** Quelque chose à régler : la phrase passe en orange. */
  warn?: boolean;
};

/** Un groupe de rubriques : pastille, nom, phrase, flèche. */
export function SettingsGroup({ title, rows }: { title: string; rows: readonly SettingsRow[] }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="px-1 text-base font-semibold text-muted-foreground">{title}</h2>
      <ul className="flex flex-col overflow-hidden rounded-card bg-card shadow-card ring-1 ring-border">
        {rows.map(({ href, label, hint, icon: Icon, warn }) => (
          <li key={href} className="group/ligne">
            <Link href={href} className="flex items-center gap-3 pl-4 outline-none hover:bg-muted focus-visible:bg-muted active:bg-muted">
              <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-control bg-accent text-accent-foreground">
                <Icon className="size-6" />
              </span>
              {/* Le trait commence après la pastille, comme dans les réglages d'un téléphone. */}
              <span className="flex min-h-18 min-w-0 flex-1 items-center gap-3 border-b border-border py-3 pr-4 group-last/ligne:border-b-0">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-heading text-lg leading-tight font-bold">{label}</span>
                  <span className={cn("text-sm wrap-break-word", warn ? "font-medium text-soon" : "text-muted-foreground")}>{hint}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Cadre d'une rubrique : retour, titre, une phrase d'explication. */
export function SettingsPage({
  title,
  intro,
  back = { href: "/parametres", label: "Réglages" },
  children,
}: {
  title: string;
  intro?: ReactNode;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6 py-2">
      <div className="flex flex-col gap-2">
        <Link
          href={back.href}
          className="inline-flex min-h-12 items-center gap-2 self-start rounded-control text-base font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft aria-hidden className="size-5" />
          {back.label}
        </Link>
        <header className="flex flex-col gap-2">
          <h1 className="font-heading text-3xl font-bold">{title}</h1>
          {intro ? <p className="text-base text-muted-foreground">{intro}</p> : null}
        </header>
      </div>
      {children}
    </div>
  );
}

/** Une carte d'une rubrique, avec son titre. */
export function SettingsCard({ id, title, className, children }: { id: string; title: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border", className)}>
      <h2 id={id} className="font-heading text-lg font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}
