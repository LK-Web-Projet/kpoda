import type { ReactNode } from "react";
import type { ServiceCategory } from "@/components/kpoda/category-icon";
import { cn } from "@/lib/utils";
import { Mascot, MASCOTS, type MascotId, type MascotMood } from "./mascot";

/**
 * Les personnages de la page de présentation, repris dans l'application pour qu'on y retrouve le même monde :
 * inscription, pages vides, réussites. Toujours décoratifs : le texte à côté dit tout.
 */

/** Une rangée de personnages, serrés comme sur la page de présentation. */
export function Troupe({ ids = MASCOTS, mood = "calm", className }: { ids?: readonly MascotId[]; mood?: MascotMood; className?: string }) {
  return (
    <div aria-hidden className={cn("flex items-end justify-center gap-1.5", className)}>
      {ids.map((id) => (
        <Mascot key={id} id={id} mood={mood} className="w-12 min-w-0 shrink" />
      ))}
    </div>
  );
}

/** Page ou liste vide : un ou plusieurs personnages, une phrase, et l'action qui fait avancer. */
export function MascotNote({
  ids,
  mood = "calm",
  title,
  children,
  action,
  className,
}: {
  ids: readonly MascotId[];
  mood?: MascotMood;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col items-center gap-3 rounded-card bg-card px-5 py-6 text-center ring-1 ring-border", className)}>
      <div aria-hidden className="flex items-end justify-center gap-2">
        {ids.map((id) => (
          <Mascot key={id} id={id} mood={mood} className={ids.length === 1 ? "w-20" : "w-16"} />
        ))}
      </div>
      <p className="font-heading text-xl font-bold text-balance">{title}</p>
      {children ? <div className="max-w-[42ch] text-base text-muted-foreground">{children}</div> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </section>
  );
}

/** Le personnage d'un service : SBEE, SONEB, CanalBox par leur code ; sinon par catégorie. */
export function mascotFor(category: ServiceCategory, providerCode?: string | null): MascotId {
  if (providerCode === "SBEE") return "sbee";
  if (providerCode === "SONEB") return "soneb";
  if (providerCode === "CANALBOX") return "net";
  switch (category) {
    case "electricity":
      return "sbee";
    case "water":
      return "soneb";
    case "housing":
      return "loyer";
    case "school":
      return "ecole";
    case "internet":
    case "tv":
    case "subscription":
      return "net";
    default:
      return "tontine";
  }
}
