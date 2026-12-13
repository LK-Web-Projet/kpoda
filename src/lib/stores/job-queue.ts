/**
 * File des tâches vue du back-office (contrat : JobQueue, src/core/ops/types.ts).
 *
 * Lecture : requêtes directes sur les tables de pg-boss (schéma « pgboss », créé par le worker).
 * Dates : pg-boss les garde avec un fuseau, que l'adaptateur Prisma ignore. D'où « AT TIME ZONE 'UTC' »
 * partout, sinon tout est décalé dès que la base n'est pas réglée en UTC.
 * Écriture (lancer, relancer, annuler) : toujours par pg-boss lui-même, ouvert le temps de l'action,
 * sans migration, sans planificateur ni surveillance : seul le worker les porte.
 */
import "server-only";
import { PgBoss } from "pg-boss";
import type { JobQueue, QueuedJob, QueueRow } from "@/core/ops";
import type { Db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

const log = logger.child({ module: "taches" });
type QueueDb = Pick<Db, "$queryRaw">;

/** Connexion propre à pg-boss : son adaptateur Prisma échoue au démarrage (type « regclass » non pris en charge). */
async function withBoss<T>(run: (boss: PgBoss) => Promise<T>): Promise<T> {
  const boss = new PgBoss({ connectionString: env.DATABASE_URL, max: 1, schema: "pgboss", migrate: false, supervise: false, schedule: false, registerInstance: false });
  boss.on("error", (error) => log.error("pg-boss", { error: error instanceof Error ? error.message : String(error) }));
  await boss.start();
  try {
    return await run(boss);
  } finally {
    await boss.stop({ graceful: false });
  }
}

/** Résultat d'une tâche : pg-boss enveloppe les valeurs simples ; on ne garde que les objets. */
const asResult = (output: unknown): Record<string, unknown> | null =>
  output !== null && typeof output === "object" && !Array.isArray(output) ? (output as Record<string, unknown>) : null;

const errorText = (output: unknown): string | null => {
  const message = asResult(output)?.message ?? asResult(output)?.value;
  return typeof message === "string" ? message.trim().split("\n")[0]!.slice(0, 300) : null;
};

type JobRow = {
  id: string;
  name: string;
  state: string;
  created_on: Date;
  start_after: Date | null;
  completed_on: Date | null;
  retry_count: number;
  provider: string | null;
  output: unknown;
};

const toJob = (row: JobRow): QueuedJob => ({
  id: row.id,
  name: row.name,
  state: row.state,
  createdAt: row.created_on,
  startAfter: row.start_after,
  completedAt: row.completed_on,
  retryCount: row.retry_count,
  providerCode: row.provider,
  error: errorText(row.output),
});

export function pgBossQueue(db: QueueDb): JobQueue {
  return {
    async overview(failedSince) {
      const [installed] = await db.$queryRaw<Array<{ ok: boolean }>>`SELECT to_regclass('pgboss.job') IS NOT NULL AS "ok"`;
      if (!installed?.ok) return null;
      const rows = await db.$queryRaw<
        Array<{ name: string; waiting: number; active: number; failed: number; state: string | null; started_on: Date | null; completed_on: Date | null; output: unknown }>
      >`
        SELECT q."name", c."waiting", c."active", f."failed", l."state", l."started_on", l."completed_on", l."output"
        FROM pgboss.queue q
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE j."state" < 'active')::int AS "waiting", count(*) FILTER (WHERE j."state" = 'active')::int AS "active"
          FROM pgboss.job j WHERE j."name" = q."name" AND j."state" <= 'active'
        ) c
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS "failed" FROM pgboss.job j
          WHERE j."name" = q."name" AND j."state" = 'failed' AND j."completed_on" >= (${failedSince}::timestamp AT TIME ZONE 'UTC')
        ) f
        LEFT JOIN LATERAL (
          SELECT j."state"::text AS "state", j."started_on" AT TIME ZONE 'UTC' AS "started_on", j."completed_on" AT TIME ZONE 'UTC' AS "completed_on", j."output" FROM pgboss.job j
          WHERE j."name" = q."name" AND j."completed_on" IS NOT NULL AND j."state" <> 'cancelled'
          ORDER BY j."completed_on" DESC LIMIT 1
        ) l ON true`;
      const queues = rows.map(
        (r): QueueRow => ({
          name: r.name,
          waiting: r.waiting,
          active: r.active,
          failed: r.failed,
          last: r.state ? { state: r.state, startedAt: r.started_on, completedAt: r.completed_on, result: asResult(r.output) } : null,
        }),
      );
      const latest = Math.max(0, ...queues.map((q) => q.last?.completedAt?.getTime() ?? 0));
      return { queues, lastActivityAt: latest > 0 ? new Date(latest) : null };
    },
    async failures(since, limit) {
      const rows = await db.$queryRaw<JobRow[]>`
        SELECT "id"::text, "name", "state"::text, "created_on" AT TIME ZONE 'UTC' AS "created_on", "start_after" AT TIME ZONE 'UTC' AS "start_after", "completed_on" AT TIME ZONE 'UTC' AS "completed_on", "retry_count", "data"->>'providerCode' AS "provider", "output"
        FROM pgboss.job WHERE "state" = 'failed' AND job."completed_on" >= (${since}::timestamp AT TIME ZONE 'UTC') ORDER BY job."completed_on" DESC LIMIT ${limit}`;
      return rows.map(toJob);
    },
    async waiting(limit) {
      const rows = await db.$queryRaw<JobRow[]>`
        SELECT "id"::text, "name", "state"::text, "created_on" AT TIME ZONE 'UTC' AS "created_on", "start_after" AT TIME ZONE 'UTC' AS "start_after", "completed_on" AT TIME ZONE 'UTC' AS "completed_on", "retry_count", "data"->>'providerCode' AS "provider", "output"
        FROM pgboss.job WHERE "state" < 'active' ORDER BY job."created_on" LIMIT ${limit}`;
      return rows.map(toJob);
    },
    async send(name) {
      return withBoss(async (boss) => (await boss.send(name, null)) !== null);
    },
    async retry(name, id) {
      // Une seule tâche en attente à la fois (file « stately ») : s'il y en a déjà une, la base refuse.
      const [busy] = await db.$queryRaw<Array<{ ok: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM pgboss.job w JOIN pgboss.job j ON j."name" = w."name" AND COALESCE(j."singleton_key", '') = COALESCE(w."singleton_key", '')
          WHERE j."name" = ${name} AND j."id" = ${id}::uuid AND w."state" = 'retry'
        ) AS "ok"`;
      if (busy?.ok) return false;
      return withBoss(async (boss) => Number((await boss.retry(name, id)).affected) > 0);
    },
    async cancel(name, id) {
      const [waiting] = await db.$queryRaw<Array<{ ok: boolean }>>`
        SELECT EXISTS (SELECT 1 FROM pgboss.job WHERE "name" = ${name} AND "id" = ${id}::uuid AND "state" < 'active') AS "ok"`;
      if (!waiting?.ok) return false;
      return withBoss(async (boss) => Number((await boss.cancel(name, id)).affected) > 0);
    },
  };
}
