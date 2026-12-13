/**
 * Point d'entrée du worker (conteneur « worker ») : files pg-boss et tâches planifiées
 * (documentation/idéé.md, section 10 ; liste des tâches : src/jobs/handlers/index.ts).
 *
 * Lancement : `pnpm worker` (relance à chaque modification) ou `pnpm worker:start`.
 * Le worker a besoin d'une base qui accepte plusieurs connexions (Prisma Postgres en ligne,
 * ou PostgreSQL classique) : la base locale `prisma dev` n'en accepte qu'une à la fois.
 *
 * pg-boss crée ses propres tables dans le schéma « pgboss », à part des tables de l'application.
 */
import "dotenv/config";
import { PgBoss } from "pg-boss";

const DAY_S = 86_400;

async function main() {
  // Après dotenv : ces modules lisent l'environnement dès leur chargement.
  const { env } = await import("./src/lib/env");
  const { logger } = await import("./src/lib/logger");
  const { cronOf, JOBS, SYNC_ACCOUNT, TIME_ZONE } = await import("./src/jobs/handlers");
  const log = logger.child({ module: "worker" });

  const boss = new PgBoss({ connectionString: env.DATABASE_URL, schema: "pgboss", application_name: "kpoda-worker" });
  boss.on("error", (error) => log.error("pg-boss", { error: error instanceof Error ? error.message : String(error) }));
  await boss.start();

  for (const job of JOBS) {
    const options = {
      expireInSeconds: job.expireInSeconds,
      retryLimit: job.retryLimit,
      // 30 s, puis environ 2 min (section 10, « Règles de politesse »).
      retryDelay: 30,
      retryBackoff: true,
      retryDelayMax: 300,
      deleteAfterSeconds: 7 * DAY_S,
    };
    if (await boss.getQueue(job.name)) await boss.updateQueue(job.name, options);
    // « stately » : au plus une tâche en attente et une en cours (par compte pour sync-account).
    else await boss.createQueue(job.name, { ...options, policy: "stately" });
  }

  const ctx = {
    async enqueueSync(data: { accountId: string; providerCode: string }) {
      // Jamais deux synchronisations du même compte ; une seule à la fois par fournisseur (groupe).
      const id = await boss.send(SYNC_ACCOUNT, data, { singletonKey: data.accountId, group: { id: data.providerCode } });
      return id !== null;
    },
  };

  for (const job of JOBS) {
    const workOptions = job.name === SYNC_ACCOUNT ? { localConcurrency: 3, groupConcurrency: 1 } : {};
    await boss.work(job.name, workOptions, async (jobs) => {
      let output: Record<string, unknown> = {};
      for (const j of jobs) {
        const started = Date.now();
        try {
          output = await job.run(j.data, ctx);
          log.info("Tâche terminée", { tache: job.name, dureeMs: Date.now() - started, ...output });
        } catch (error) {
          log.error("Tâche en échec", { tache: job.name, error: error instanceof Error ? error.message : String(error) });
          throw error; // pg-boss la réessaie selon la file
        }
      }
      return output; // gardé 7 jours avec la tâche : page « Tâches » du back-office
    });
    const cron = cronOf(job.name);
    if (cron) await boss.schedule(job.name, cron, null, { tz: TIME_ZONE, missed: "once" });
    if (job.runOnStart) await boss.send(job.name, null);
  }

  log.info("Worker démarré", { taches: JOBS.map((j) => j.name).join(", ") });

  const stop = async (signal: string) => {
    log.info("Arrêt du worker", { signal });
    await boss.stop({ graceful: true, timeout: 30_000 });
    process.exit(0);
  };
  process.once("SIGINT", () => void stop("SIGINT"));
  process.once("SIGTERM", () => void stop("SIGTERM"));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
