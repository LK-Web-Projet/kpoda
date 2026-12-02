/**
 * Données initiales : catalogue des fournisseurs (SBEE, SONEB, manuels…).
 * Lancement : pnpm db:seed. À implémenter (phase 1).
 */
import "dotenv/config";

async function main() {
  console.log("[seed] Rien à insérer pour l'instant.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
