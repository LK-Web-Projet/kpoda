/**
 * Page « Mes services » : filtrer par type et chercher, dans la page déjà affichée (aucun appel au serveur :
 * une référence ou un prénom cherché ne part nulle part).
 *
 * Le type est ce que la personne lit sur la carte : SBEE, Loyer… ou la catégorie qu'elle a donnée à une
 * « Autre échéance » (Location véhicule). « assurance » et « Assurance » sont le même type.
 */
import { normalizeText } from "./format/text";

export type FilterItem = {
  readonly typeKey: string;
  readonly typeLabel: string;
  /** Mots où chercher, déjà normalisés. */
  readonly words: string;
  /** Référence chez le fournisseur, sans espaces ; vide sinon. */
  readonly reference: string;
};

export function filterItem(service: {
  readonly name: string;
  readonly typeLabel: string;
  readonly providerLabel: string;
  /** « Électricité », « Eau »… */
  readonly categoryLabel: string;
  readonly reference: string | null;
  /** Prénom du proche qui partage ce service. */
  readonly sharedBy: string | null;
}): FilterItem {
  return {
    typeKey: normalizeText(service.typeLabel) || service.typeLabel,
    typeLabel: service.typeLabel,
    words: normalizeText([service.name, service.typeLabel, service.providerLabel, service.categoryLabel, service.sharedBy ?? ""].join(" ")),
    reference: normalizeText(service.reference ?? "").replaceAll(" ", ""),
  };
}

export type ServiceType = { readonly key: string; readonly label: string; readonly count: number };

/** Types que la personne possède, dans l'ordre de ses services. */
export function serviceTypes(items: readonly FilterItem[]): ServiceType[] {
  const types = new Map<string, ServiceType>();
  for (const { typeKey, typeLabel } of items) {
    const known = types.get(typeKey);
    types.set(typeKey, { key: typeKey, label: known?.label ?? typeLabel, count: (known?.count ?? 0) + 1 });
  }
  return [...types.values()];
}

/** Chaque mot tapé commence un mot du service, ou fait partie de sa référence (3 caractères au moins). */
export function matchesSearch(item: FilterItem, query: string): boolean {
  const terms = normalizeText(query).split(" ").filter(Boolean);
  if (terms.length === 0) return true;
  const inReference = (text: string) => text.length >= 3 && item.reference.includes(text);
  return inReference(terms.join("")) || terms.every((term) => ` ${item.words}`.includes(` ${term}`) || inReference(term));
}
