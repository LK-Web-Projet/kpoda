/**
 * La page « Tâches » sans worker : quand c'est le réveil (src/core/automation/alarm.ts) qui fait le travail,
 * mêmes écrans, à partir de son état. Le worker tourne : rien ne change, c'est sa file qui répond.
 */
import type { AlarmStore } from "../automation/alarm";
import { isWorkerActive } from "./jobs";
import type { JobQueue } from "./types";

/** Réveil toutes les 15 minutes : sans passage depuis deux tours et un peu, il est arrêté. */
export const ALARM_SILENCE_MS = 35 * 60_000;

export function withAlarm(queue: JobQueue, alarm: AlarmStore, now: () => Date): JobQueue {
  async function alarmActive(): Promise<Date | null> {
    const overview = await queue.overview(now());
    if (isWorkerActive(overview?.lastActivityAt ?? null, now())) return null;
    const last = await alarm.lastPassAt();
    return last && now().getTime() - last.getTime() <= ALARM_SILENCE_MS ? last : null;
  }
  return {
    ...queue,
    async overview(failedSince) {
      const last = await alarmActive();
      if (!last) return queue.overview(failedSince);
      const queues = (await alarm.tasks()).map((t) => ({
        name: t.name,
        waiting: 0,
        active: 0,
        failed: t.error !== null && t.finishedAt !== null && t.finishedAt >= failedSince ? 1 : 0,
        last: { state: t.error === null ? "completed" : "failed", startedAt: t.startedAt, completedAt: t.finishedAt, result: t.result, error: t.error },
      }));
      return { queues, lastActivityAt: last, by: "alarm" };
    },
    async failures(since, limit) {
      return (await alarmActive()) ? [] : queue.failures(since, limit);
    },
    async waiting(limit) {
      return (await alarmActive()) ? [] : queue.waiting(limit);
    },
    async send(name) {
      if (!(await alarmActive())) return queue.send(name);
      await alarm.request(name);
      return true;
    },
  };
}
