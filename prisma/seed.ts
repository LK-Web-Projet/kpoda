/**
 * Données initiales : catalogue des fournisseurs (table Provider).
 * Lancement : pnpm db:seed (sans risque à relancer : chaque fournisseur est créé ou mis à jour).
 *
 * - Les fournisseurs sont créés en BETA : seuls l'équipe et les testeurs les voient.
 *   Leur activation (ACTIVE) et leur ordre se règlent ensuite depuis l'administration.
 * - Une relance ne touche ni au statut ni à l'ordre déjà réglés : seuls le nom,
 *   la famille et la catégorie sont mis à jour.
 * - À l'étape 4 (documentation/pipeline.md), cette liste sera remplacée par
 *   le registre du code (src/core/providers/registry.ts), source unique de vérité.
 */
import "dotenv/config";
import { db } from "../src/lib/db";
import type { ProviderKind } from "../src/generated/prisma/client";

type CatalogEntry = {
  code: string;
  kind: ProviderKind;
  category: "electricity" | "water" | "tv" | "internet" | "housing" | "school" | "other";
  label: string;
  sortOrder: number;
};

const catalog: CatalogEntry[] = [
  { code: "SBEE", kind: "BILLS", category: "electricity", label: "SBEE – Électricité", sortOrder: 10 },
  { code: "SONEB", kind: "BILLS", category: "water", label: "SONEB – Eau", sortOrder: 20 },
  { code: "LOYER", kind: "MANUAL", category: "housing", label: "Loyer", sortOrder: 100 },
  { code: "SCOLARITE", kind: "MANUAL", category: "school", label: "Scolarité", sortOrder: 110 },
  { code: "TONTINE", kind: "MANUAL", category: "other", label: "Tontine", sortOrder: 120 },
  { code: "AUTRE", kind: "MANUAL", category: "other", label: "Autre échéance", sortOrder: 900 },
];

async function main() {
  for (const { code, kind, category, label, sortOrder } of catalog) {
    await db.provider.upsert({
      where: { code },
      create: { code, kind, category, label, sortOrder, status: "BETA" },
      update: { kind, category, label },
    });
  }
  const total = await db.provider.count();
  console.log(`[seed] Catalogue à jour : ${catalog.length} fournisseurs traités, ${total} en base.`);
}

main()
  .catch((error) => {
    console.error("[seed] Échec :", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
