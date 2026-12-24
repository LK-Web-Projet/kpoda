/**
 * « Vos catégories » : les catégories qu'une personne a écrites elle-même dans « Autre échéance »
 * (« Location véhicule »), proposées ensuite comme tuiles et en tête des suggestions.
 *
 * Rien n'est enregistré à part : la liste est relue à partir de ses propres services « Autre ».
 * Supprimer le dernier service d'une catégorie la retire de la liste. Les services partagés par un
 * proche n'y entrent pas (ce sont ses catégories à lui). Côté équipe, tout reste « Autre échéance ».
 */
import { loadAccount } from "./sync";
import type { ServiceDeps } from "./types";

/** Code du fournisseur « Autre échéance », le seul qui a une catégorie libre. */
export const CUSTOM_CATEGORY_PROVIDER = "AUTRE";
/** Au-delà, la page « Ajouter » deviendrait une longue liste. */
export const MAX_CUSTOM_CATEGORIES = 8;

export type CustomCategory = {
  readonly label: string;
  /** Nombre de services de cette catégorie. */
  readonly count: number;
  /** Pour choisir l'icône : voiture, assurance… (« other » sinon). */
  readonly kind: CustomCategoryKind;
};

export type CustomCategoryKind = "vehicle" | "insurance" | "credit" | "health" | "tax" | "group" | "security" | "other";

/** « location véhicule », « Location  Véhicule » et « Location vehicule » sont la même catégorie. */
export const categoryKey = (label: string): string =>
  label.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").replace(/\s+/g, " ").trim();

const KINDS: ReadonlyArray<readonly [CustomCategoryKind, RegExp]> = [
  ["vehicle", /vehicule|voiture|auto|moto|zem|taxi|transport|carburant|essence|camion/],
  ["insurance", /assurance/],
  ["credit", /credit|pret|banque|microfinance|emprunt|dette/],
  ["health", /sante|hopital|clinique|medic|pharmacie|mutuelle/],
  ["tax", /impot|taxe|mairie|patente/],
  ["group", /cotisation|association|eglise|groupe|club/],
  ["security", /gardiennage|gardien|securite/],
];

export const categoryKind = (label: string): CustomCategoryKind => {
  const key = categoryKey(label);
  return KINDS.find(([, pattern]) => pattern.test(key))?.[0] ?? "other";
};

/** Regroupe les catégories écrites (sans doublon), les plus utilisées d'abord, puis par ordre alphabétique. */
export function customCategories(labels: ReadonlyArray<string | null | undefined>): CustomCategory[] {
  const groups = new Map<string, { label: string; count: number }>();
  for (const raw of labels) {
    const label = raw?.replace(/\s+/g, " ").trim();
    if (!label) continue;
    const key = categoryKey(label);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { label, count: 1 });
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr"))
    .slice(0, MAX_CUSTOM_CATEGORIES)
    .map((g) => ({ ...g, kind: categoryKind(g.label) }));
}

/** Les siennes d'abord, puis les suggestions habituelles qui ne font pas doublon. */
export function mergeSuggestions(mine: readonly CustomCategory[], defaults: readonly string[]): string[] {
  const seen = new Set(mine.map((c) => categoryKey(c.label)));
  return [...mine.map((c) => c.label), ...defaults.filter((d) => !seen.has(categoryKey(d)))];
}

/** Les catégories d'une personne, d'après ses propres services « Autre échéance ». */
export async function listCustomCategories(deps: ServiceDeps, userId: string): Promise<CustomCategory[]> {
  const labels: string[] = [];
  for (const follow of await deps.store.listFollows(userId)) {
    if (follow.shared) continue;
    const { account, provider } = await loadAccount(deps, follow.serviceAccountId);
    if (provider.code === CUSTOM_CATEGORY_PROVIDER && account.identifiers.category) labels.push(account.identifiers.category);
  }
  return customCategories(labels);
}
