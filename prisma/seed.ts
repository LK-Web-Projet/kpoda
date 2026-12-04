/**
 * Données initiales : catalogue des fournisseurs (table Provider).
 * Lancement : pnpm db:seed (sans risque à relancer).
 *
 * Source unique : le registre du code (src/core/providers/registry.ts).
 * Les nouveaux fournisseurs arrivent en BETA ; leur activation et leur ordre se règlent
 * ensuite depuis l'administration et ne sont jamais écrasés par une relance.
 */
import "dotenv/config";
import { providers } from "../src/core/providers/registry";
import { db } from "../src/lib/db";
import { syncProviderCatalog } from "../src/lib/providers/catalog";

async function main() {
  const report = await syncProviderCatalog(db, providers);
  console.log(
    `[seed] Catalogue à jour : ${report.created.length} créé(s), ${report.updated.length} mis à jour.` +
      (report.created.length > 0 ? ` Nouveaux (BETA) : ${report.created.join(", ")}.` : ""),
  );
  if (report.orphans.length > 0) {
    console.warn(`[seed] En base mais absents du registre (à désactiver dans l'admin) : ${report.orphans.join(", ")}.`);
  }
}

main()
  .catch((error) => {
    console.error("[seed] Échec :", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
