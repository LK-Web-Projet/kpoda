/**
 * État du réveil en base (contrat : src/core/automation/alarm.ts ; référence : alarm-memory-store.ts).
 * La ligne « reveil » porte le verrou et l'empreinte du secret ; les autres, une par tâche.
 * Elle est créée par `pnpm reveil activer` (scripts/reveil.ts) : sans elle, le réveil est coupé.
 */
import "server-only";
import type { AlarmStore, TaskResult } from "@/core/automation";
import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/db";

export const ALARM_ROW = "reveil";

const asResult = (value: unknown): TaskResult | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as TaskResult) : null;
const asJson = (result: TaskResult) => result as Prisma.InputJsonObject;

export function prismaAlarmStore(db: Pick<Db, "scheduledTask">): AlarmStore {
  return {
    async tokenHash() {
      return (await db.scheduledTask.findUnique({ where: { name: ALARM_ROW }, select: { tokenHash: true } }))?.tokenHash ?? null;
    },
    async acquire(now, until) {
      // Une seule requête : de deux passages simultanés, un seul modifie la ligne.
      const { count } = await db.scheduledTask.updateMany({
        where: { name: ALARM_ROW, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
        data: { startedAt: now, lockedUntil: until },
      });
      return count === 1;
    },
    async release(startedAt, finishedAt, result) {
      // Un passage trop long a pu perdre sa place : il ne libère pas celle du suivant.
      await db.scheduledTask.updateMany({ where: { name: ALARM_ROW, startedAt }, data: { lockedUntil: null, finishedAt, result: asJson(result) } });
    },
    async tasks() {
      const rows = await db.scheduledTask.findMany({
        where: { name: { not: ALARM_ROW } },
        select: { name: true, startedAt: true, finishedAt: true, succeededAt: true, result: true, error: true },
      });
      return rows.map((row) => ({ ...row, result: asResult(row.result) }));
    },
    async record(task) {
      const { name, startedAt, finishedAt } = task;
      const data =
        "result" in task
          ? { startedAt, finishedAt, succeededAt: startedAt, result: asJson(task.result), error: null }
          : { startedAt, finishedAt, error: task.error };
      await db.scheduledTask.upsert({ where: { name }, create: { name, ...data }, update: data });
    },
    async lastPassAt() {
      return (await db.scheduledTask.findUnique({ where: { name: ALARM_ROW }, select: { startedAt: true } }))?.startedAt ?? null;
    },
    async request(name) {
      await db.scheduledTask.updateMany({ where: { name }, data: { succeededAt: null } });
    },
  };
}
