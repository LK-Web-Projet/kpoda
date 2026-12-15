import type { ReactNode } from "react";

/** « Partagés avec vous » : titre et explication, au-dessus des services d'un proche. */
export function SharedSection({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="partages-avec-vous" className="flex flex-col gap-3">
      <div>
        <h2 id="partages-avec-vous" className="scroll-mt-24 font-heading text-xl font-bold">
          Partagés avec vous
        </h2>
        <p className="text-sm text-muted-foreground">Vous pouvez les consulter. Ils ne comptent pas dans votre total.</p>
      </div>
      {children}
    </section>
  );
}
