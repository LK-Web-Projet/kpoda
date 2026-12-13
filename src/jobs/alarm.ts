/** Assemblage du réveil (src/core/automation/alarm.ts) : les tâches du worker, lancées depuis le site. */
import "server-only";
import { type AlarmReport, runAlarm } from "@/core/automation";
import { queueSummary } from "@/core/ops";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaAlarmStore } from "@/lib/stores/alarm";
import { pgBossQueue } from "@/lib/stores/job-queue";
import { cronOf, JOBS } from "./handlers";

const log = logger.child({ module: "reveil" });

export async function runAlarmPass(): Promise<AlarmReport> {
  const started = Date.now();
  const report = await runAlarm({
    store: prismaAlarmStore(db),
    now: () => new Date(),
    workerRunning: async () => (await queueSummary(pgBossQueue(db), new Date())).worker.status === "running",
    cronOf,
    async run(name, data, ctx) {
      const job = JOBS.find((j) => j.name === name);
      if (!job) throw new Error(`Tâche inconnue : ${name}`);
      return job.run(data, ctx);
    },
    onError: (name, error) => log.error("Tâche en échec", { tache: name, error: error instanceof Error ? error.message : String(error) }),
  });
  log.info("Passage terminé", { dureeMs: Date.now() - started, ...report });
  return report;
}
