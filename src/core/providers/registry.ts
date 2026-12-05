/**
 * Registre des fournisseurs : SOURCE UNIQUE de vérité (documentation/idéé.md, sections 7.4 et 19).
 *
 * Ajouter un fournisseur = un dossier `<code>/` (index.ts + fixtures/) et une ligne ici.
 * Aucune migration : la table Provider est synchronisée depuis ce registre
 * (src/lib/providers/catalog.ts, lancé par `pnpm db:seed`), en BETA à la création.
 */
import { NotFoundError } from "@/core/errors";
import type { ProviderDefinition } from "./contract";
import { canalBox } from "./canalbox";
import { manualProviders } from "./manual";
import { sbee } from "./sbee";
import { soneb } from "./soneb";

const PROVIDER_CODE = /^[A-Z][A-Z0-9_]{1,19}$/;

function buildRegistry(list: readonly ProviderDefinition[]): readonly ProviderDefinition[] {
  const codes = new Set<string>();
  for (const provider of list) {
    if (!PROVIDER_CODE.test(provider.code)) throw new Error(`Code fournisseur invalide : ${provider.code}`);
    if (codes.has(provider.code)) throw new Error(`Code fournisseur en double : ${provider.code}`);
    codes.add(provider.code);
  }
  return Object.freeze([...list]);
}

export const providers = buildRegistry([
  sbee,
  soneb,
  canalBox, // 🌐 abonnement : date de fin
  ...manualProviders, // LOYER 🏠, SCOLARITE 🎒, TONTINE 🤝, ABONNEMENT 🔁, AUTRE 📌
  // canalPlus,       // ← futur : une ligne
]);

/** Fournisseur par code, ou undefined (code saisi, venu d'une URL…). */
export function findProvider(code: string): ProviderDefinition | undefined {
  const wanted = code.trim().toUpperCase();
  return providers.find((p) => p.code === wanted);
}

/** Fournisseur par code ; inconnu : NotFoundError. */
export function getProvider(code: string): ProviderDefinition {
  const provider = findProvider(code);
  if (!provider) throw new NotFoundError(`Fournisseur inconnu : ${code}`);
  return provider;
}
