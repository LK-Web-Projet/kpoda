import type { ReactNode } from "react";

/** Mise en forme des textes légaux : titres, paragraphes lisibles, bandeau « version provisoire ». */
export function LegalPage({ title, version, children }: { title: string; version: string; children: ReactNode }) {
  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-5 py-4 text-base leading-relaxed [&_h2]:mt-4 [&_h2]:font-heading [&_h2]:text-xl [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">{title}</h1>
        <p className="text-sm text-muted-foreground">Version {version}</p>
        <p role="note" className="rounded-control bg-soon-bg px-3.5 py-3 text-sm font-medium text-soon">
          Version provisoire, en cours de relecture par un juriste avant l&apos;ouverture au public.
        </p>
      </header>
      {children}
    </article>
  );
}
