"use client";

/**
 * Services dont un proche reçoit les rappels : « Tous mes services », ou seulement ceux cochés
 * (page Proches).
 *
 * Le choix est envoyé par des champs cachés (services = all | some, un serviceId par service
 * choisi), jamais par les cases elles-mêmes : une remise à zéro du formulaire ne peut pas
 * transformer « ceux que je choisis » en « tous ».
 */
import { useRef, useState } from "react";
import { useFormResets } from "@/components/kpoda/use-form-resets";
import type { ShareableService } from "@/core/use-cases";

const row =
  "flex cursor-pointer items-start gap-3 rounded-control bg-card p-3 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50";
const box = "mt-0.5 size-6 shrink-0 accent-primary";

export function ServiceChoice({
  id,
  services,
  allServices = true,
  followIds = [],
  legend = "Les services qu'il reçoit",
  laterHint = "Un service ajouté plus tard ne sera pas envoyé",
}: {
  /** Distingue les formulaires de la page (groupes de boutons radio). */
  id: string;
  services: readonly Pick<ShareableService, "followId" | "name" | "providerCode">[];
  allServices?: boolean;
  followIds?: readonly string[];
  legend?: string;
  laterHint?: string;
}) {
  const [all, setAll] = useState(allServices);
  const [chosen, setChosen] = useState<readonly string[]>(followIds);
  const ref = useRef<HTMLFieldSetElement>(null);
  const resets = useFormResets(ref);
  const toggle = (followId: string, checked: boolean) => setChosen((ids) => (checked ? [...ids, followId] : ids.filter((x) => x !== followId)));

  return (
    <fieldset ref={ref}>
      <legend className="mb-2 text-base font-semibold">{legend}</legend>
      <input type="hidden" name="services" value={all ? "all" : "some"} />
      {all ? null : chosen.map((followId) => <input key={followId} type="hidden" name="serviceId" value={followId} />)}

      <div key={resets} className="flex flex-col gap-2">
        <label className={row}>
          <input type="radio" name={`choix-${id}`} checked={all} onChange={() => setAll(true)} className={box} />
          <span className="flex flex-col">
            <span className="text-base font-medium">Tous mes services</span>
            <span className="text-sm text-muted-foreground">Y compris ceux que j&apos;ajouterai plus tard</span>
          </span>
        </label>
        <label className={row}>
          <input type="radio" name={`choix-${id}`} checked={!all} onChange={() => setAll(false)} className={box} />
          <span className="flex flex-col">
            <span className="text-base font-medium">Seulement ceux que je choisis</span>
            <span className="text-sm text-muted-foreground">{laterHint}</span>
          </span>
        </label>
        {all ? null : (
          <div className="flex flex-col gap-1 pl-3" role="group" aria-label="Services à envoyer">
            {services.map((s, i) => (
              <label key={s.followId} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-1 py-2">
                <input
                  // Aucune case : le navigateur le dit avant l'envoi, et rien de ce qui est déjà saisi n'est perdu.
                  ref={i === 0 ? (input) => input?.setCustomValidity(chosen.length === 0 ? "Cochez au moins un service." : "") : undefined}
                  type="checkbox"
                  checked={chosen.includes(s.followId)}
                  onChange={(e) => toggle(s.followId, e.target.checked)}
                  className="size-6 shrink-0 accent-primary"
                />
                <span className="min-w-0 text-base font-medium break-words">{s.name}</span>
                <span className="text-sm text-muted-foreground">{s.providerCode}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </fieldset>
  );
}
