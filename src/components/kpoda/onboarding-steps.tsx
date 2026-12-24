import { Mascot, type MascotId } from "./mascot";

/** Indicateur « Étape 2 sur 3 » du parcours d'inscription (documentation/idéé.md, section 12.1), avec un personnage par étape. */
const STEPS = ["Vous", "Votre premier service", "Vos rappels"] as const;
const GUIDES: readonly MascotId[] = ["loyer", "sbee", "soneb"];

export function OnboardingSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end justify-between gap-3">
        <p className="text-sm font-semibold text-muted-foreground">
          Étape {current} sur {STEPS.length} · {STEPS[current - 1]}
        </p>
        <Mascot id={GUIDES[current - 1]} className="-mb-1 w-12 shrink-0" />
      </div>
      <ol aria-hidden className="grid grid-cols-3 gap-1.5">
        {STEPS.map((label, i) => (
          <li key={label} className={`h-2 rounded-full ${i < current ? "bg-primary" : "bg-muted"}`} />
        ))}
      </ol>
    </div>
  );
}
