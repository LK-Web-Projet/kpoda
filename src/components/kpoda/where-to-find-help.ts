/**
 * Textes de l'aide « Où trouver ma référence ? », communs au formulaire (fenêtre) et à la page Aide
 * (même ancre : le lien du formulaire y mène quand JavaScript n'est pas encore chargé).
 * Fichier sans "use client" : appelable depuis une page serveur comme depuis le formulaire.
 */
import type { ProviderFieldHelp } from "@/core/providers/contract";
import type { WhereToFindHelp } from "@/components/kpoda/where-to-find";

/**
 * Fournisseurs dont la page Aide montre le document d'exemple (facture, box).
 * Des codes seulement : ce fichier part aussi dans le navigateur, avec le formulaire.
 */
export const AIDE_REFERENCE_CODES: readonly string[] = ["SBEE", "SONEB", "CANALBOX"];

/** Ancre de la question dans la page Aide : « reference-sbee ». */
export const helpAnchor = (providerCode: string) => `reference-${providerCode.toLowerCase()}`;

export function whereToFindHelp(
  provider: { readonly code: string; readonly shortLabel: string },
  field: { readonly label: string; readonly help?: ProviderFieldHelp },
): WhereToFindHelp | undefined {
  if (!field.help) return undefined;
  const noun = field.label.toLowerCase(); // « référence abonné », « code de réabonnement »
  const inAide = AIDE_REFERENCE_CODES.includes(provider.code);
  return {
    ...field.help,
    trigger: `Vous ne savez pas où trouver votre ${noun} ? ${field.help.seeLabel ?? (field.help.image ? "Voir sur une facture" : "Voir l'explication")}`,
    title: `Où trouver votre ${noun} ${provider.shortLabel} ?`,
    fallbackHref: inAide ? `/aide#${helpAnchor(provider.code)}` : "/aide#faq",
  };
}
