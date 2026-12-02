/**
 * Point d'entrée du worker (conteneur « worker ») : files pg-boss et tâches planifiées.
 * Voir documentation/idéé.md, section 10. À implémenter (phase 3).
 */
import "dotenv/config";

async function main() {
  console.log("[worker] Kpoda : worker à implémenter (pg-boss, tâches planifiées).");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
