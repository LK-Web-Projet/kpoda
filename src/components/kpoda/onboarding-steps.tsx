/** Indicateur « Étape 2 sur 3 » du parcours d'inscription (documentation/idéé.md, section 12.1). */
const STEPS = ["Votre numéro", "Votre premier service", "Vos rappels"] as const;

export function OnboardingSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-muted-foreground">
        Étape {current} sur {STEPS.length} · {STEPS[current - 1]}
      </p>
      <ol aria-hidden className="grid grid-cols-3 gap-1.5">
        {STEPS.map((label, i) => (
          <li key={label} className={`h-2 rounded-full ${i < current ? "bg-primary" : "bg-muted"}`} />
        ))}
      </ol>
    </div>
  );
}
